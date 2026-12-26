package managedruntime

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

const (
	ConnectedAccountRequestAuthLookupPath       = "/connected-accounts/request-auth/lookup"
	ConnectedAccountRequestAuthFailurePath      = "/connected-accounts/request-auth/auth-failure"
	ConnectedAccountRequestAuthQuotaFailurePath = "/connected-accounts/request-auth/quota-failure"
	ConnectedAccountCapabilityHeader            = "x-happier-connected-account-capability"
	connectedAccountExhaustedHeader             = "X-Happier-Connected-Account-Exhausted"
	// Quota reports keep their existing request-auth transport lifetime.
	requestAuthBrokerTransportTimeout = 30 * time.Second
	// An authentication-failure report may trigger the daemon's canonical
	// request-auth recovery, which owns a 300-second ceiling (bounded OAuth
	// rotation plus account projection). This report is a recovery transport,
	// not an ordinary operation: it waits out that recovery window with the
	// same slightly-larger 310-second transport ceiling the generated daemon
	// clients use. Caller cancellation still terminates it early.
	requestAuthRecoveryReportTimeout = 310 * time.Second
)

type HTTPBrokerConfig struct {
	CapabilityPath     string `json:"capabilityPath"`
	ConsumerAccessPath string `json:"consumerAccessPath,omitempty"`
}

type HTTPBroker struct {
	config HTTPBrokerConfig
	client *http.Client
}

type requestAuthTransportTuple struct {
	materializationID  string
	subjectScopeDigest string
	daemonHTTPPort     int
	capability         string
}

type BrokerHTTPError struct {
	StatusCode int
	Code       string
}

func (e *BrokerHTTPError) Error() string {
	return fmt.Sprintf("connected-account request-auth broker rejected the operation (status %d, code %s)", e.StatusCode, e.Code)
}

// The pinned SDK turns net/http transport errors into generic 500s. A request-auth
// refusal is an HTTP result, so carry its public broker projection through the
// SDK's normal status/body path. Private daemon causes remain in the daemon log.
func (e *BrokerHTTPError) providerResponse(request *http.Request) *http.Response {
	status, code := http.StatusServiceUnavailable, "broker_unavailable"
	if e.Code == "request_auth_unauthorized" || e.Code == "request_auth_purpose_forbidden" || e.Code == "request_auth_not_active" {
		status, code = http.StatusForbidden, "source_unavailable"
	}
	setServingResponseHeader(request, "x-happier-provider-broker-error-code", code)
	body := `{"type":"error","error":{"type":"permission_error","code":"` + code + `","message":"Happier refused this request: ` + code + `."}}`
	return &http.Response{StatusCode: status, Status: fmt.Sprintf("%d %s", status, http.StatusText(status)),
		Header: http.Header{"Content-Type": []string{"application/json"}},
		Body:   io.NopCloser(strings.NewReader(body)), ContentLength: int64(len(body)), Request: request}
}

// The pinned SDK carries the serving Gin context into its executor requests.
// Set host-owned headers there because the codec reshapes errors and does not
// forward arbitrary upstream response headers.
func setServingResponseHeader(request *http.Request, name, value string) {
	if serving, ok := request.Context().Value("gin").(*gin.Context); ok && serving != nil {
		serving.Header(name, value)
	}
}

func NewHTTPBroker(config HTTPBrokerConfig) (*HTTPBroker, error) {
	if config.ConsumerAccessPath != "" {
		if !filepath.IsAbs(config.ConsumerAccessPath) {
			return nil, fmt.Errorf("consumer access path must be absolute")
		}
	} else if !filepath.IsAbs(config.CapabilityPath) {
		return nil, fmt.Errorf("request-auth capability path must be absolute")
	}
	return &HTTPBroker{
		config: config,
		client: &http.Client{
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return errors.New("request-auth broker redirects are not allowed")
			},
		},
	}, nil
}

func (b *HTTPBroker) LookupRequestAuth(ctx context.Context, purpose QualifiedPurpose) (RequestAuthHeaders, error) {
	if err := purpose.validate(); err != nil {
		return RequestAuthHeaders{}, fmt.Errorf("request-auth purpose is invalid: %w", err)
	}
	var lease RequestAuthHeaders
	_, err := b.post(ctx, ConnectedAccountRequestAuthLookupPath, struct {
		Purpose QualifiedPurpose `json:"purpose"`
	}{Purpose: purpose}, &lease, 0)
	if err != nil {
		return RequestAuthHeaders{}, err
	}
	if err := validateRequestAuthHeaders(lease, time.Now()); err != nil {
		return RequestAuthHeaders{}, fmt.Errorf("request-auth broker returned an invalid lease: %w", err)
	}
	return lease, nil
}

func (b *HTTPBroker) ReportAuthFailure(ctx context.Context, request ConnectedAccountAuthFailureRequest) (RequestAuthFailureOutcome, error) {
	if request.NormalizedFailure.Class != "authentication" {
		return RequestAuthFailureOutcome{}, fmt.Errorf("auth-failure report must use authentication class")
	}
	var outcome RequestAuthFailureOutcome
	if _, err := b.post(ctx, ConnectedAccountRequestAuthFailurePath, request, &outcome, requestAuthRecoveryReportTimeout); err != nil {
		return RequestAuthFailureOutcome{}, err
	}
	if !validFailureStatus(outcome.Status) {
		return RequestAuthFailureOutcome{}, fmt.Errorf("request-auth broker returned an invalid failure outcome")
	}
	return outcome, nil
}

func (b *HTTPBroker) ReportQuotaFailure(ctx context.Context, request ConnectedAccountQuotaFailureRequest) (RequestAuthFailureOutcome, error) {
	if request.NormalizedFailure.Class != "quota" {
		return RequestAuthFailureOutcome{}, fmt.Errorf("quota-failure report must use quota class")
	}
	var outcome RequestAuthFailureOutcome
	headers, err := b.post(ctx, ConnectedAccountRequestAuthQuotaFailurePath, request, &outcome, requestAuthBrokerTransportTimeout)
	if err != nil {
		return RequestAuthFailureOutcome{}, err
	}
	if !validFailureStatus(outcome.Status) {
		return RequestAuthFailureOutcome{}, fmt.Errorf("request-auth broker returned an invalid failure outcome")
	}
	values := headers.Values(connectedAccountExhaustedHeader)
	outcome.AccountExhausted = len(values) == 1 && values[0] == "1"
	return outcome, nil
}

func (b *HTTPBroker) post(ctx context.Context, path string, input, output any, operationTimeout time.Duration) (http.Header, error) {
	if b == nil || b.client == nil {
		return nil, fmt.Errorf("request-auth broker is not initialized")
	}
	transport, err := b.readTransportTuple(ctx)
	if err != nil {
		return nil, err
	}
	body, err := json.Marshal(input)
	if err != nil {
		return nil, fmt.Errorf("encode request-auth broker request: %w", err)
	}
	endpoint := url.URL{
		Scheme: "http",
		Host:   fmt.Sprintf("127.0.0.1:%d", transport.daemonHTTPPort),
		Path:   path,
	}
	// Lookup is subordinate to the native request: Home admission and OAuth
	// materialization may outlast a transport phase without exhausting that
	// request. Failure reports retain their own recovery/transport contracts.
	operationCtx := ctx
	if operationTimeout > 0 {
		var cancelOperation context.CancelFunc
		operationCtx, cancelOperation = context.WithTimeout(ctx, operationTimeout)
		defer cancelOperation()
	}
	request, err := http.NewRequestWithContext(operationCtx, http.MethodPost, endpoint.String(), bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("create request-auth broker request: %w", err)
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set(ConnectedAccountCapabilityHeader, transport.capability)
	response, err := b.client.Do(request)
	if err != nil {
		return nil, fmt.Errorf("request-auth broker operation failed: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusUnauthorized {
		return nil, &BrokerHTTPError{
			StatusCode: http.StatusServiceUnavailable,
			Code:       "request_auth_unavailable",
		}
	}
	// The daemon's strict lease schema owns credential/header bounds. Its
	// admitted response may exceed a catalog-sized or phase-local envelope.
	responseBody, err := io.ReadAll(response.Body)
	if err != nil {
		return nil, fmt.Errorf("read request-auth broker response: %w", err)
	}
	if err := decodeBrokerEnvelope(response.StatusCode, responseBody, output); err != nil {
		return nil, err
	}
	return response.Header, nil
}

func (b *HTTPBroker) readTransportTuple(ctx context.Context) (requestAuthTransportTuple, error) {
	path := b.config.CapabilityPath
	if b.config.ConsumerAccessPath != "" {
		scope, ok := requestConsumerScope(ctx)
		if !ok || scope.path != b.config.ConsumerAccessPath {
			return requestAuthTransportTuple{}, &BrokerHTTPError{StatusCode: http.StatusServiceUnavailable, Code: "request_auth_unavailable"}
		}
		path = scope.access.CapabilityPath
	}
	transport, err := readScopedCapability(path)
	if err != nil {
		return requestAuthTransportTuple{}, err
	}
	return transport, nil
}

func decodeBrokerEnvelope(status int, body []byte, output any) error {
	var envelope map[string]json.RawMessage
	if err := decodeStrictJSON(body, &envelope); err != nil {
		return fmt.Errorf("request-auth broker returned invalid JSON")
	}
	rawOK, hasOK := envelope["ok"]
	if !hasOK {
		return fmt.Errorf("request-auth broker response omitted ok")
	}
	var ok bool
	if err := json.Unmarshal(rawOK, &ok); err != nil {
		return fmt.Errorf("request-auth broker response has invalid ok")
	}
	if status == http.StatusOK {
		if !ok || len(envelope) != 2 {
			return fmt.Errorf("request-auth broker success envelope is invalid")
		}
		rawValue, hasValue := envelope["value"]
		if !hasValue || decodeStrictJSON(rawValue, output) != nil {
			return fmt.Errorf("request-auth broker success value is invalid")
		}
		return nil
	}
	if ok || len(envelope) != 2 {
		return fmt.Errorf("request-auth broker error envelope is invalid")
	}
	rawError, hasError := envelope["error"]
	if !hasError {
		return fmt.Errorf("request-auth broker error envelope omitted error")
	}
	var wireError struct {
		Code string `json:"code"`
	}
	if err := decodeStrictJSON(rawError, &wireError); err != nil {
		return fmt.Errorf("request-auth broker error value is invalid")
	}
	if !validBrokerErrorCode(status, wireError.Code) {
		return fmt.Errorf("request-auth broker error code is invalid")
	}
	return &BrokerHTTPError{StatusCode: status, Code: wireError.Code}
}

func decodeStrictJSON(data []byte, output any) error {
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(output); err != nil {
		return err
	}
	var trailing any
	if err := decoder.Decode(&trailing); !errors.Is(err, io.EOF) {
		if err == nil {
			return fmt.Errorf("trailing JSON")
		}
		return err
	}
	return nil
}

func readScopedCapability(path string) (requestAuthTransportTuple, error) {
	data, err := readBoundedPrivateFile(path, 64*1024)
	if err != nil {
		return requestAuthTransportTuple{}, &BrokerHTTPError{
			StatusCode: http.StatusServiceUnavailable,
			Code:       "request_auth_unavailable",
		}
	}
	var document struct {
		V                  int    `json:"v"`
		MaterializationID  string `json:"materializationId"`
		SubjectScopeDigest string `json:"subjectScopeDigest"`
		Capability         string `json:"capability"`
		HTTPPort           int    `json:"httpPort"`
	}
	if err := decodeStrictJSON(data, &document); err != nil {
		return requestAuthTransportTuple{}, fmt.Errorf("request-auth capability document is invalid")
	}
	decoded, err := base64.RawURLEncoding.DecodeString(document.Capability)
	if document.V != 2 ||
		document.MaterializationID == "" ||
		len(document.MaterializationID) > 256 ||
		document.MaterializationID != strings.TrimSpace(document.MaterializationID) ||
		!isLowerHexSHA256(document.SubjectScopeDigest) ||
		err != nil ||
		len(decoded) != 32 ||
		document.HTTPPort < 1 ||
		document.HTTPPort > 65535 {
		return requestAuthTransportTuple{}, fmt.Errorf("request-auth capability document is invalid")
	}
	return requestAuthTransportTuple{
		materializationID:  document.MaterializationID,
		subjectScopeDigest: document.SubjectScopeDigest,
		daemonHTTPPort:     document.HTTPPort,
		capability:         document.Capability,
	}, nil
}

func isLowerHexSHA256(value string) bool {
	if len(value) != 64 {
		return false
	}
	for _, character := range value {
		if (character < '0' || character > '9') &&
			(character < 'a' || character > 'f') {
			return false
		}
	}
	return true
}

func readBoundedPrivateFile(path string, limit int64) ([]byte, error) {
	return readPrivateFile(path, limit)
}

// A zero limit is used for the host-owned consumer census: no capacity policy
// exists for its admitted subjects. Capability documents retain their own bound.
type privateFileSnapshot struct {
	path   os.FileInfo
	parent os.FileInfo
}

func inspectPrivateFile(path string) (privateFileSnapshot, error) {
	parentInfo, err := os.Lstat(filepath.Dir(path))
	if err != nil {
		return privateFileSnapshot{}, err
	}
	if parentInfo.Mode()&os.ModeSymlink != 0 || !parentInfo.Mode().IsDir() {
		return privateFileSnapshot{}, fmt.Errorf("private file parent is unsafe")
	}
	pathInfo, err := os.Lstat(path)
	if err != nil {
		return privateFileSnapshot{}, err
	}
	if pathInfo.Mode()&os.ModeSymlink != 0 || !pathInfo.Mode().IsRegular() {
		return privateFileSnapshot{}, fmt.Errorf("private file path is unsafe")
	}
	if runtime.GOOS != "windows" && pathInfo.Mode().Perm()&0o077 != 0 {
		return privateFileSnapshot{}, fmt.Errorf("private file permissions are too broad")
	}
	return privateFileSnapshot{path: pathInfo, parent: parentInfo}, nil
}

func readPrivateFile(path string, limit int64) ([]byte, error) {
	snapshot, err := inspectPrivateFile(path)
	if err != nil {
		return nil, err
	}
	return readInspectedPrivateFile(path, snapshot, limit)
}

func readInspectedPrivateFile(path string, snapshot privateFileSnapshot, limit int64) ([]byte, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	fileInfo, err := file.Stat()
	if err != nil {
		return nil, err
	}
	if !fileInfo.Mode().IsRegular() || !os.SameFile(snapshot.path, fileInfo) {
		return nil, fmt.Errorf("private file changed during open")
	}
	if runtime.GOOS != "windows" {
		if fileInfo.Mode().Perm()&0o077 != 0 {
			return nil, fmt.Errorf("private file permissions are too broad")
		}
	}
	var reader io.Reader = file
	if limit > 0 {
		reader = io.LimitReader(file, limit+1)
	}
	data, err := io.ReadAll(reader)
	if err != nil {
		return nil, err
	}
	if limit > 0 && int64(len(data)) > limit {
		return nil, fmt.Errorf("private file is too large")
	}
	finalPathInfo, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	finalParentInfo, err := os.Lstat(filepath.Dir(path))
	if err != nil {
		return nil, err
	}
	if finalPathInfo.Mode()&os.ModeSymlink != 0 ||
		!finalPathInfo.Mode().IsRegular() ||
		!os.SameFile(fileInfo, finalPathInfo) {
		return nil, fmt.Errorf("private file changed during read")
	}
	if finalParentInfo.Mode()&os.ModeSymlink != 0 ||
		!finalParentInfo.Mode().IsDir() ||
		!os.SameFile(snapshot.parent, finalParentInfo) {
		return nil, fmt.Errorf("private file parent changed during read")
	}
	return data, nil
}

func validFailureStatus(status FailureStatus) bool {
	switch status {
	case FailureStatusStaleContext, FailureStatusCurrentUnchanged, FailureStatusCurrentChanged, FailureStatusDenied:
		return true
	default:
		return false
	}
}

func validBrokerErrorCode(status int, code string) bool {
	switch status {
	case http.StatusUnauthorized:
		return code == "request_auth_unauthorized"
	case http.StatusForbidden:
		return code == "request_auth_purpose_forbidden"
	case http.StatusConflict:
		return code == "request_auth_not_active"
	case http.StatusServiceUnavailable:
		return code == "request_auth_unavailable"
	default:
		return false
	}
}
