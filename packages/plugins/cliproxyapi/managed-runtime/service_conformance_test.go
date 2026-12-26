package managedruntime

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"runtime/pprof"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/iotest"
	"time"

	"github.com/gorilla/websocket"
	sdkhandlers "github.com/router-for-me/CLIProxyAPI/v8/sdk/api/handlers"
	coreauth "github.com/router-for-me/CLIProxyAPI/v8/sdk/cliproxy/auth"
)

// Keep SDK startup catalog fetching at the same network boundary used by the
// upstream characterization harness. The embedded generation equality test must
// not race public catalog updates from an earlier service in this test process.
// Other HTTP traffic and real registry/executor behavior remain unchanged.
func TestMain(m *testing.M) {
	previous := http.DefaultTransport
	// Keep the concrete transport type: SDK paths clone *http.Transport.
	catalogProxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	proxyURL, err := url.Parse(catalogProxy.URL)
	if err != nil {
		panic(err)
	}
	transport := previous.(*http.Transport).Clone()
	transport.Proxy = func(request *http.Request) (*url.URL, error) {
		if request.URL.Host == "raw.githubusercontent.com" || request.URL.Host == "models.router-for.me" {
			return proxyURL, nil
		}
		if previous.(*http.Transport).Proxy != nil {
			return previous.(*http.Transport).Proxy(request)
		}
		return nil, nil
	}
	http.DefaultTransport = transport
	code := m.Run()
	http.DefaultTransport = previous
	transport.CloseIdleConnections()
	catalogProxy.Close()
	os.Exit(code)
}

func TestManagedGatewayLeavesCredentialRefreshToBroker(t *testing.T) {
	cfg := Config{
		Host: "127.0.0.1", Port: reserveLoopbackPort(t), DownstreamBearer: "fixture-downstream",
		RuntimeDir: t.TempDir(), AuthEntries: []AuthEntry{testAuthEntry("codex", ProviderCodex, "upstream")},
		Protocols: []ProviderProtocol{ProtocolOpenAIResponses},
	}
	gateway, err := NewGateway(cfg, testRuntimeIdentity(), &sequenceBroker{}, &protocolFixtureRoundTripper{})
	if err != nil {
		t.Fatal(err)
	}
	cancel, result := runGateway(t, gateway)
	defer stopGateway(t, cancel, result)
	_ = awaitManagedHealthIdentity(t, cfg)

	// The SDK cancels the loop asynchronously. Give it the same settling
	// window as gateway readiness, then look for an actual live worker.
	deadline := time.Now().Add(5 * time.Second)
	for {
		var goroutines bytes.Buffer
		if err := pprof.Lookup("goroutine").WriteTo(&goroutines, 1); err != nil {
			t.Fatal(err)
		}
		if !bytes.Contains(goroutines.Bytes(), []byte("/auth.(*authAutoRefreshLoop).")) {
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("managed gateway still runs the SDK credential auto-refresh loop")
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func TestPinnedSDKRequestAuthRefusalKeepsTypedStatusWithoutUpstreamOrReplay(t *testing.T) {
	vectors := readRequestAuthHTTPVectors(t)
	for _, scenario := range []struct {
		name                               string
		provider                           Provider
		protocol                           ProviderProtocol
		path, body, vectorName, brokerCode string
		brokerStatus                       int
	}{
		{"codex", ProviderCodex, ProtocolOpenAIResponses, "/v1/responses", `{"model":"gpt-6.1-sol","input":"hello"}`, "unavailable", "broker_unavailable", 503},
		{"codex-stream", ProviderCodex, ProtocolOpenAIResponses, "/v1/responses", `{"model":"gpt-6.1-sol","input":"hello","stream":true}`, "unavailable", "broker_unavailable", 503},
		{"claude", ProviderClaude, ProtocolAnthropic, "/v1/messages", `{"model":"claude-sonnet-4-6","max_tokens":16,"messages":[{"role":"user","content":"hello"}]}`, "unavailable", "broker_unavailable", 503},
		{"retired", ProviderCodex, ProtocolOpenAIResponses, "/v1/responses", `{"model":"gpt-6.1-sol","input":"hello"}`, "not-active", "source_unavailable", 403},
		{"invalid-daemon-response", ProviderCodex, ProtocolOpenAIResponses, "/v1/responses", `{"model":"gpt-6.1-sol","input":"hello"}`, "unknown-error-code", "broker_unavailable", 503},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			var vector *requestAuthHTTPVector
			for _, candidate := range append(vectors.Responses, vectors.InvalidResponses...) {
				if candidate.Name == scenario.vectorName {
					vector = &candidate
					break
				}
			}
			if vector == nil {
				t.Fatalf("missing canonical Protocol vector: %s", scenario.vectorName)
			}
			var lookups atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, _ *http.Request) {
				lookups.Add(1)
				writer.Header().Set("Content-Type", "application/json")
				writer.WriteHeader(vector.Status)
				_, _ = writer.Write(vector.Body)
			}))
			defer server.Close()
			runtimeDir := t.TempDir()
			capabilityPath := filepath.Join(runtimeDir, "capability.json")
			writeCapabilityV2(t, capabilityPath, testCapability(3), server.Listener.Addr().(*net.TCPAddr).Port)
			broker, err := NewHTTPBroker(HTTPBrokerConfig{CapabilityPath: capabilityPath})
			if err != nil {
				t.Fatal(err)
			}
			cfg := Config{Host: "127.0.0.1", Port: reserveLoopbackPort(t), DownstreamBearer: "fixture-downstream",
				RuntimeDir: runtimeDir, AuthEntries: []AuthEntry{testAuthEntry(string(scenario.provider), scenario.provider, "upstream")},
				Protocols: []ProviderProtocol{scenario.protocol}}
			upstream := &protocolFixtureRoundTripper{}
			gateway, err := NewGateway(cfg, testRuntimeIdentity(), broker, upstream)
			if err != nil {
				t.Fatal(err)
			}
			cancel, result := runGateway(t, gateway)
			defer stopGateway(t, cancel, result)
			_ = awaitManagedHealthIdentity(t, cfg)
			response := postJSON(t, cfg, scenario.path, scenario.body)
			body := readResponse(t, response)
			if response.StatusCode != scenario.brokerStatus {
				t.Fatalf("request-auth refusal status = %d, want %d; body=%s", response.StatusCode, scenario.brokerStatus, body)
			}
			if response.Header.Get("x-happier-provider-broker-error-code") != scenario.brokerCode || !strings.Contains(body, `"type":"permission_error"`) {
				t.Fatalf("request-auth refusal lost canonical broker body: %s", body)
			}
			if len(upstream.requests()) != 0 || lookups.Load() != 1 {
				t.Fatalf("request-auth refusal upstream=%d lookups=%d, want 0/1", len(upstream.requests()), lookups.Load())
			}
		})
	}
}

func TestPinnedSDKQuotaExhaustionUsesOnlyTheDaemonVerdict(t *testing.T) {
	const marker = "X-Happier-Connected-Account-Exhausted"
	const keyLimitBody = `{"error":{"code":403,"message":"Key limit exceeded","metadata":{"limit_source":"openrouter_key_limit","scope":"key_limit","limit_usd":50,"spend_usd":52,"resets_at":"2026-10-12T00:00:00.000Z"}}}`
	for _, scenario := range []struct {
		name, status, markerValue, wantMarker string
	}{
		{"affirmative", "current_changed", "1", "exhausted-account"},
		{"stale", "stale_context", "", ""},
		{"invalid verdict", "current_changed", "2", ""},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			lease := validLease("upstream", nil)
			lease.CredentialContext.Account.AccountID = "exhausted-account"
			var lookups, reports, requests atomic.Int32
			daemon := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
				writer.Header().Set("Content-Type", "application/json")
				switch request.URL.Path {
				case ConnectedAccountRequestAuthLookupPath:
					lookups.Add(1)
					_ = json.NewEncoder(writer).Encode(map[string]any{"ok": true, "value": lease})
				case ConnectedAccountRequestAuthQuotaFailurePath:
					reports.Add(1)
					var report ConnectedAccountQuotaFailureRequest
					if err := json.NewDecoder(request.Body).Decode(&report); err != nil {
						t.Errorf("decode quota report: %v", err)
						http.Error(writer, "invalid quota report", http.StatusBadRequest)
						return
					}
					evidence := report.NormalizedFailure.Evidence
					if report.CredentialContext.Account != lease.CredentialContext.Account || evidence.HTTPStatus == nil || *evidence.HTTPStatus != http.StatusForbidden || evidence.ProviderCode != "openrouter_key_limit" {
						t.Errorf("quota report lost the admitted account or original vendor refusal: %+v", report)
					}
					if scenario.markerValue != "" {
						writer.Header().Set(marker, scenario.markerValue)
					}
					_, _ = fmt.Fprintf(writer, `{"ok":true,"value":{"status":%q}}`, scenario.status)
				default:
					http.NotFound(writer, request)
				}
			}))
			defer daemon.Close()
			runtimeDir := t.TempDir()
			capabilityPath := filepath.Join(runtimeDir, "capability.json")
			writeCapabilityV2(t, capabilityPath, testCapability(3), daemon.Listener.Addr().(*net.TCPAddr).Port)
			broker, err := NewHTTPBroker(HTTPBrokerConfig{CapabilityPath: capabilityPath})
			if err != nil {
				t.Fatal(err)
			}
			cfg := Config{Host: "127.0.0.1", Port: reserveLoopbackPort(t), DownstreamBearer: "fixture-downstream",
				RuntimeDir: runtimeDir, AuthEntries: []AuthEntry{testAuthEntry("codex", ProviderCodex, "upstream")},
				Protocols: []ProviderProtocol{ProtocolAnthropic}}
			upstream := roundTripFunc(func(request *http.Request) (*http.Response, error) {
				requests.Add(1)
				header := make(http.Header)
				header.Set("Content-Type", "application/json")
				header.Set(marker, "spoofed-account")
				return &http.Response{StatusCode: http.StatusForbidden, Status: "403 Forbidden", Header: header,
					Body: io.NopCloser(strings.NewReader(keyLimitBody)), Request: request}, nil
			})
			gateway, err := NewGateway(cfg, testRuntimeIdentity(), broker, upstream)
			if err != nil {
				t.Fatal(err)
			}
			cancel, result := runGateway(t, gateway)
			defer stopGateway(t, cancel, result)
			_ = awaitManagedHealthIdentity(t, cfg)
			response := postJSON(t, cfg, "/v1/messages", `{"model":"gpt-6.1-sol","max_tokens":16,"stream":true,"messages":[{"role":"user","content":"hello"}]}`)
			body := readResponse(t, response)
			if response.StatusCode != http.StatusPaymentRequired || !strings.Contains(body, "Key limit exceeded") {
				t.Fatalf("downstream refusal status=%d body=%s", response.StatusCode, body)
			}
			if lookups.Load() != 1 || reports.Load() != 1 || requests.Load() != 1 {
				t.Fatalf("requests, credential lookups, and quota reports = %d/%d/%d, want 1/1/1", requests.Load(), lookups.Load(), reports.Load())
			}
			if got := response.Header.Get(marker); got != scenario.wantMarker {
				t.Fatalf("downstream exhaustion marker = %q, want %q", got, scenario.wantMarker)
			}
		})
	}
}

func TestPinnedSDKBoundPurposeDoesNotForwardUpstreamBrokerControlHeaders(t *testing.T) {
	// Derive the header names from their Protocol owner, rather than freezing a
	// second reserved-header list in this cross-language conformance fixture.
	protocol, err := os.ReadFile(filepath.Join("..", "..", "..", "protocol", "src", "providers", "brokerRouteGrantV1.ts"))
	if err != nil {
		t.Fatal(err)
	}
	headers := regexp.MustCompile(`export const PROVIDER_BROKER_APPLICATION_[A-Z_]+_HEADER = '([^']+)'`).FindAllSubmatch(protocol, -1)
	if len(headers) == 0 {
		t.Fatal("Protocol broker-control headers were not found")
	}
	for _, status := range []int{http.StatusForbidden, http.StatusTooManyRequests} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			var calls atomic.Int32
			upstream := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, _ *http.Request) {
				calls.Add(1)
				writer.Header().Set("Content-Type", "application/json")
				for _, header := range headers {
					writer.Header().Set(string(header[1]), "forged-broker-control")
				}
				writer.WriteHeader(status)
				_, _ = io.WriteString(writer, `{"error":{"message":"fixture upstream refusal","type":"fixture"}}`)
			}))
			defer upstream.Close()
			upstreamURL, err := url.Parse(upstream.URL)
			if err != nil {
				t.Fatal(err)
			}
			// Redirect only the external network boundary; the SDK route, executor,
			// request-auth lease and default passthrough configuration remain real.
			transport := roundTripFunc(func(request *http.Request) (*http.Response, error) {
				forwarded := request.Clone(request.Context())
				forwarded.URL.Scheme = upstreamURL.Scheme
				forwarded.URL.Host = upstreamURL.Host
				return upstream.Client().Transport.RoundTrip(forwarded)
			})
			cfg := Config{Host: "127.0.0.1", Port: reserveLoopbackPort(t), RuntimeDir: t.TempDir(),
				DownstreamBearer: "fixture-downstream",
				AuthEntries:      []AuthEntry{testAuthEntry("codex", ProviderCodex, "openai-upstream")},
				Protocols:        []ProviderProtocol{ProtocolOpenAIResponses}}
			broker := &sequenceBroker{leases: []RequestAuthHeaders{validLease("current-upstream", nil)}}
			gateway, err := NewGateway(cfg, testRuntimeIdentity(), broker, transport)
			if err != nil {
				t.Fatal(err)
			}
			cancel, result := runGateway(t, gateway)
			defer stopGateway(t, cancel, result)
			_ = awaitManagedHealthIdentity(t, cfg)
			response := postJSON(t, cfg, "/v1/responses", `{"model":"gpt-6.1-sol","input":"hello"}`)
			body := readResponse(t, response)
			if calls.Load() == 0 || response.StatusCode != status || !strings.Contains(body, "fixture upstream refusal") {
				t.Fatalf("upstream refusal not preserved: calls=%d status=%d body=%s", calls.Load(), response.StatusCode, body)
			}
			for _, header := range headers {
				if values, present := response.Header[http.CanonicalHeaderKey(string(header[1]))]; present {
					t.Errorf("provider-originated control header %s reached downstream: %v", header[1], values)
				}
			}
		})
	}
}

func TestPinnedSDKMixedServingUsesFinalLeaseAfterExecutorShaping(t *testing.T) {
	t.Setenv("MANAGEMENT_PASSWORD", "ambient-management-secret-must-stay-unreachable")
	port := reserveLoopbackPort(t)
	runtimeDir := t.TempDir()
	cfg := Config{
		Host:             "127.0.0.1",
		Port:             port,
		DownstreamBearer: "downstream-session-bearer",
		RuntimeDir:       runtimeDir,
		AuthEntries: []AuthEntry{
			testAuthEntry("codex", ProviderCodex, "openai-upstream"),
			testAuthEntry("claude", ProviderClaude, "anthropic-upstream"),
		},
		Protocols: []ProviderProtocol{
			ProtocolOpenAIChat,
			ProtocolOpenAIResponses,
			ProtocolAnthropic,
		},
		ModelListEnabled: true,
	}
	broker := &sequenceBroker{leases: []RequestAuthHeaders{
		validLease("codex-current", map[string]string{"Chatgpt-Account-Id": "account-current"}),
		validLease("claude-current", nil),
		validLease("codex-chat-current", map[string]string{"Chatgpt-Account-Id": "account-chat-current"}),
	}}
	upstream := &protocolFixtureRoundTripper{}
	gateway, err := newGatewayForConformance(cfg, testRuntimeIdentity(), broker, upstream, func(auth *coreauth.Auth) {
		auth.Metadata["account_id"] = "stale-registration-account"
		auth.Metadata["access_token"] = "stale-registration-token"
	})
	if err != nil {
		t.Fatalf("newGatewayForConformance() error = %v", err)
	}
	cancel, runResult := runGateway(t, gateway)
	defer stopGateway(t, cancel, runResult)

	healthIdentity := awaitManagedHealthIdentity(t, cfg)
	if healthIdentity.ContractVersion != WrapperContractVersion || healthIdentity.SDKVersion != PinnedSDKVersion {
		t.Fatalf("health identity versions = %#v", healthIdentity)
	}
	if len(healthIdentity.Protocols) != 3 ||
		healthIdentity.Protocols[0] != ProtocolOpenAIChat ||
		healthIdentity.Protocols[1] != ProtocolOpenAIResponses ||
		healthIdentity.Protocols[2] != ProtocolAnthropic {
		t.Fatalf("health identity protocols = %#v", healthIdentity.Protocols)
	}
	if healthIdentity.WrapperBuildVersion != testRuntimeIdentity().WrapperBuildVersion ||
		!healthIdentity.ModelListEnabled ||
		len(healthIdentity.Protocols) != 3 ||
		len(healthIdentity.Purposes) != 2 {
		t.Fatalf("managed health identity = %#v", healthIdentity)
	}
	catalog := gateway.Catalog()
	assertGeneratedCatalogMatchesRegisteredSDK(t, catalog, cfg.AuthEntries)
	if !catalogContains(catalog, ProviderCodex, "gpt-6.1-sol") {
		t.Fatal("credential-free catalog omitted pinned Codex compatibility model")
	}
	if !catalogContains(catalog, ProviderClaude, "claude-sonnet-4-6") {
		t.Fatal("credential-free catalog omitted pinned Claude compatibility model")
	}
	for _, model := range catalog {
		if model.AccountEntitlementVerified {
			t.Fatalf("catalog model %s incorrectly claims account entitlement", model.ID)
		}
	}
	if got := len(broker.purposes()); got != 0 {
		t.Fatalf("catalog performed %d credential lookups, want credential-free static SDK source", got)
	}
	httpCatalog := getStrictOpenAIModelCatalog(t, cfg)
	assertCatalogMatchesRegisteredModels(t, httpCatalog, catalog)
	if got := len(broker.purposes()); got != 0 {
		t.Fatalf("HTTP model catalog performed %d credential lookups, want credential-free static SDK source", got)
	}

	codexResponse := postJSON(t, cfg, "/v1/responses", `{"model":"gpt-6.1-sol","input":"hello"}`)
	if codexResponse.StatusCode != http.StatusOK {
		t.Fatalf("Codex downstream status = %d, body=%s", codexResponse.StatusCode, readResponse(t, codexResponse))
	}
	_ = codexResponse.Body.Close()

	claudeResponse := postJSON(t, cfg, "/v1/messages", `{"model":"claude-sonnet-4-6","max_tokens":16,"messages":[{"role":"user","content":"hello"}]}`)
	if claudeResponse.StatusCode != http.StatusOK {
		t.Fatalf("Claude downstream status = %d, body=%s", claudeResponse.StatusCode, readResponse(t, claudeResponse))
	}
	_ = claudeResponse.Body.Close()

	// OpenAI Chat is a distinct downstream protocol served by the same Codex executor:
	// the wrapper accepts a chat-completions request, shapes it onto the Codex Responses
	// upstream, and answers in chat-completions form. Without this leg the harness proves
	// the contract only for the Responses and Anthropic surfaces.
	chatResponse := postJSON(t, cfg, "/v1/chat/completions", `{"model":"gpt-6.1-sol","messages":[{"role":"user","content":"hello"}]}`)
	if chatResponse.StatusCode != http.StatusOK {
		t.Fatalf("OpenAI Chat downstream status = %d, body=%s", chatResponse.StatusCode, readResponse(t, chatResponse))
	}
	chatBody := readResponse(t, chatResponse)
	if !strings.Contains(chatBody, `"object":"chat.completion"`) || !strings.Contains(chatBody, `"choices"`) {
		t.Fatalf("OpenAI Chat downstream body did not keep the chat-completions protocol: %s", chatBody)
	}

	requests := upstream.requests()
	if len(requests) != 3 {
		t.Fatalf("upstream requests = %d, want 3", len(requests))
	}
	if got := requests[0].Header.Get("Authorization"); got != "Bearer codex-current" {
		t.Fatalf("Codex final Authorization = %q", got)
	}
	if got := requests[0].URL.String(); got != "https://chatgpt.com/backend-api/codex/responses" {
		t.Fatalf("Codex final upstream URL = %q", got)
	}
	if got := requests[0].Header.Get("Chatgpt-Account-Id"); got != "account-current" {
		t.Fatalf("Codex final account header = %q", got)
	}
	if strings.Contains(requests[0].Header.Get("Authorization"), "stale") {
		t.Fatal("Codex registration-time token survived final transport")
	}
	if got := requests[1].Header.Get("Authorization"); got != "Bearer claude-current" {
		t.Fatalf("Claude final Authorization = %q", got)
	}
	if got := requests[1].Header.Get("X-Api-Key"); got != "" {
		t.Fatalf("Claude stale executor API key survived = %q", got)
	}
	if got := requests[1].Header.Get("X-Claude-Code-Session-Id"); got != "" {
		t.Fatalf("Claude credential-derived session identity survived = %q", got)
	}
	if got := requests[1].Header.Get("Chatgpt-Account-Id"); got != "" {
		t.Fatalf("Claude inherited stale Codex account identity = %q", got)
	}
	if got := requests[2].URL.String(); got != "https://chatgpt.com/backend-api/codex/responses" {
		t.Fatalf("OpenAI Chat final upstream URL = %q", got)
	}
	if got := requests[2].Header.Get("Authorization"); got != "Bearer codex-chat-current" {
		t.Fatalf("OpenAI Chat final Authorization = %q", got)
	}
	if got := requests[2].Header.Get("Chatgpt-Account-Id"); got != "account-chat-current" {
		t.Fatalf("OpenAI Chat final account header = %q", got)
	}
	if strings.Contains(requests[2].Header.Get("Authorization"), "stale") {
		t.Fatal("OpenAI Chat registration-time token survived final transport")
	}

	assertStrictSurface(t, cfg, http.MethodGet, "/v0/management/config")
	assertStrictSurface(t, cfg, http.MethodGet, "/v8/management/config")
	assertStrictSurface(t, cfg, http.MethodGet, "/v8/management/oauth/auth-url?provider=claude")
	assertStrictSurface(t, cfg, http.MethodGet, "/management.html")
	assertStrictSurface(t, cfg, http.MethodGet, "/codex/callback")
	assertStrictSurface(t, cfg, http.MethodGet, "/")

	assertNoRuntimeStateFiles(t, runtimeDir)
}

// A family-looking name is not a registered model. Characterize the actual
// pinned public SDK route before exposing a newer model in source catalogs.
func TestPinnedSDKUnregisteredCodexModelsDoNotReachUpstream(t *testing.T) {
	for _, model := range []string{"gpt-5.5", "unregistered-codex-model"} {
		t.Run(model, func(t *testing.T) {
			cfg := Config{
				Host: "127.0.0.1", Port: reserveLoopbackPort(t), RuntimeDir: t.TempDir(),
				DownstreamBearer: "downstream-session-bearer",
				AuthEntries:      []AuthEntry{testAuthEntry("codex", ProviderCodex, "openai-upstream")},
				Protocols:        []ProviderProtocol{ProtocolOpenAIResponses}, ModelListEnabled: true,
			}
			broker := &sequenceBroker{leases: []RequestAuthHeaders{validLease("controlled-codex", nil)}}
			upstream := &protocolFixtureRoundTripper{}
			gateway, err := newGatewayForConformance(cfg, testRuntimeIdentity(), broker, upstream, nil)
			if err != nil {
				t.Fatal(err)
			}
			cancel, runResult := runGateway(t, gateway)
			defer stopGateway(t, cancel, runResult)
			awaitManagedHealthIdentity(t, cfg)
			if catalogContains(gateway.Catalog(), ProviderCodex, model) {
				t.Fatalf("%s unexpectedly registered", model)
			}
			response := postJSON(t, cfg, "/v1/responses", fmt.Sprintf(`{"model":%q,"input":"hello"}`, model))
			body := readResponse(t, response)
			t.Logf("model=%s status=%d body=%s upstream_requests=%d credential_lookups=%d", model, response.StatusCode, body, len(upstream.requests()), len(broker.purposes()))
			if response.StatusCode != http.StatusBadRequest {
				t.Fatalf("unregistered model accepted: status=%d body=%s", response.StatusCode, body)
			}
			var failure struct {
				Error struct {
					Type string `json:"type"`
					Code string `json:"code"`
				} `json:"error"`
			}
			if err := json.Unmarshal([]byte(body), &failure); err != nil || failure.Error.Type != "invalid_request_error" || failure.Error.Code != "model_not_found" {
				t.Fatalf("unexpected SDK refusal: %s", body)
			}
			if len(upstream.requests()) != 0 || len(broker.purposes()) != 0 {
				t.Fatal("unregistered model reached credential or upstream boundary")
			}
			// The same gateway and controlled boundary accept a registered model;
			// a broken route or unavailable fixture cannot satisfy this check.
			known := postJSON(t, cfg, "/v1/responses", `{"model":"gpt-6.1-sol","input":"hello"}`)
			knownBody := readResponse(t, known)
			if known.StatusCode != http.StatusOK || len(upstream.requests()) != 1 || len(broker.purposes()) != 1 {
				t.Fatalf("registered model failed: status=%d body=%s upstream_requests=%d credential_lookups=%d", known.StatusCode, knownBody, len(upstream.requests()), len(broker.purposes()))
			}
		})
	}
}

func assertGeneratedCatalogMatchesRegisteredSDK(t *testing.T, catalog []CatalogModel, entries []AuthEntry) {
	t.Helper()
	source, err := os.ReadFile("../src/provider/staticModels.generated.ts")
	if err != nil {
		t.Fatal(err)
	}
	const prefix = "export const CLIPROXYAPI_STATIC_MODELS = "
	_, encoded, found := bytes.Cut(source, []byte(prefix))
	if !found {
		t.Fatal("generated model export missing")
	}
	var generated map[Provider][]struct {
		ID string `json:"id"`
	}
	// Decode the generated JSON value before its TypeScript type annotation.
	if err := json.NewDecoder(bytes.NewReader(encoded)).Decode(&generated); err != nil {
		t.Fatal(err)
	}
	want := map[string]bool{}
	for _, entry := range entries {
		for _, model := range generated[entry.Provider] {
			want[string(entry.Provider)+"/"+model.ID] = true
		}
	}
	for _, model := range catalog {
		key := string(model.Provider) + "/" + model.ID
		if !want[key] {
			t.Fatalf("registered SDK model absent from generated catalog: %s", key)
		}
		delete(want, key)
	}
	if len(want) != 0 {
		t.Fatalf("generated models absent from registered SDK catalog: %v", want)
	}
}

func TestPinnedSDKSparseBindingsSeparateServingProtocolFromUpstreamAuthority(t *testing.T) {
	for _, testCase := range crossProtocolCases()[:2] {
		t.Run(testCase.name, func(t *testing.T) {
			cfg := crossProtocolConfig(t, testCase)
			cfg.Protocols = []ProviderProtocol{ProtocolOpenAIChat, ProtocolOpenAIResponses, ProtocolAnthropic}
			broker := &sequenceBroker{leases: []RequestAuthHeaders{validLease("only-bound-member", nil)}}
			upstream := &protocolFixtureRoundTripper{}
			gateway, err := NewGateway(cfg, testRuntimeIdentity(), broker, upstream)
			if err != nil {
				t.Fatal(err)
			}
			cancel, runResult := runGateway(t, gateway)
			defer stopGateway(t, cancel, runResult)
			health := awaitManagedHealthIdentity(t, cfg)
			if len(health.Protocols) != 3 || len(health.Purposes) != 1 || health.Purposes[0] != testPurpose(testCase.purpose) {
				t.Fatalf("sparse health: %#v", health)
			}
			unboundModel := "claude-sonnet-4-6"
			if testCase.provider == ProviderClaude {
				unboundModel = "gpt-6.1-sol"
			}
			for _, model := range gateway.Catalog() {
				if model.Provider != testCase.provider || model.ID == unboundModel {
					t.Fatalf("unbound catalog row: %#v", model)
				}
			}
			for _, path := range []string{"/v1/messages", "/v1/responses", "/v1/chat/completions"} {
				payload := fmt.Sprintf(`{"model":%q,"max_tokens":16,"messages":[{"role":"user","content":"hello"}],"input":"hello"}`, unboundModel)
				response := postJSON(t, cfg, path, payload)
				_ = response.Body.Close()
				if response.StatusCode < 400 {
					t.Fatalf("unbound model admitted at %s: %d", path, response.StatusCode)
				}
			}
			if len(broker.purposes()) != 0 || len(upstream.requests()) != 0 {
				t.Fatal("unbound model performed auth lookup or upstream effect")
			}
			response := postJSON(t, cfg, testCase.path, testCase.request)
			body := readResponse(t, response)
			_ = response.Body.Close()
			if response.StatusCode != http.StatusOK || !strings.Contains(body, testCase.terminal) {
				t.Fatalf("bound translation = %d: %s", response.StatusCode, body)
			}
			if purposes := broker.purposes(); len(purposes) != 1 || purposes[0] != testPurpose(testCase.purpose) {
				t.Fatalf("wrong authority: %#v", purposes)
			}
			if requests := upstream.requests(); len(requests) != 1 || requests[0].URL.Host != testCase.host {
				t.Fatalf("wrong upstream: %#v", requests)
			}
		})
	}
}

func TestPinnedSDKClaudeExecutorKeepsRequestShapingOutsideRequestTimeCredentialOwnership(t *testing.T) {
	testCases := []struct {
		name              string
		registrationToken string
		wantToolName      string
	}{
		{
			name:         "OAuth sentinel",
			wantToolName: "bash",
		},
		{
			name:              "neutral bearer sentinel",
			registrationToken: "happier-neutral-registration-sentinel",
			wantToolName:      "bash",
		},
	}
	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			port := reserveLoopbackPort(t)
			cfg := Config{
				Host:             "127.0.0.1",
				Port:             port,
				DownstreamBearer: "downstream-session-bearer",
				RuntimeDir:       t.TempDir(),
				AuthEntries: []AuthEntry{
					testAuthEntry("claude", ProviderClaude, "anthropic-upstream"),
				},
				Protocols: []ProviderProtocol{ProtocolAnthropic},
			}
			broker := &sequenceBroker{leases: []RequestAuthHeaders{validLease("claude-current", nil)}}
			upstream := &protocolFixtureRoundTripper{}
			var mutateAuth func(*coreauth.Auth)
			if testCase.registrationToken != "" {
				mutateAuth = func(auth *coreauth.Auth) {
					auth.Metadata["access_token"] = testCase.registrationToken
				}
			}
			gateway, err := newGatewayForConformance(
				cfg,
				testRuntimeIdentity(),
				broker,
				upstream,
				mutateAuth,
			)
			if err != nil {
				t.Fatalf("newGatewayForConformance() error = %v", err)
			}
			cancel, runResult := runGateway(t, gateway)
			defer stopGateway(t, cancel, runResult)
			_ = awaitManagedHealthIdentity(t, cfg)

			response := postJSON(t, cfg, "/v1/messages", `{
				"model":"claude-sonnet-4-6",
				"max_tokens":16,
				"messages":[{"role":"user","content":"hello"}],
				"tools":[{
					"name":"bash",
					"description":"fixture",
					"input_schema":{"type":"object","properties":{}}
				}]
			}`)
			if response.StatusCode != http.StatusOK {
				t.Fatalf("Claude downstream status = %d, body=%s", response.StatusCode, readResponse(t, response))
			}
			_ = response.Body.Close()

			requests := upstream.requests()
			if len(requests) != 1 {
				t.Fatalf("upstream requests = %d, want 1", len(requests))
			}
			var upstreamBody struct {
				Tools []struct {
					Name         string         `json:"name"`
					CacheControl map[string]any `json:"cache_control"`
				} `json:"tools"`
			}
			if errDecode := json.NewDecoder(requests[0].Body).Decode(&upstreamBody); errDecode != nil {
				t.Fatalf("decode Claude upstream body: %v", errDecode)
			}
			if len(upstreamBody.Tools) != 1 {
				t.Fatalf("Claude upstream tools = %#v, want one caller tool", upstreamBody.Tools)
			}
			if got := upstreamBody.Tools[0].Name; got != testCase.wantToolName {
				t.Fatalf("Claude upstream tool name = %q, want %q", got, testCase.wantToolName)
			}
			if got := upstreamBody.Tools[0].CacheControl["type"]; got != "ephemeral" {
				t.Fatalf("Claude upstream tool cache_control type = %#v, want pinned executor injection", got)
			}
			if got := requests[0].Header.Get("Authorization"); got != "Bearer claude-current" {
				t.Fatalf("Claude final Authorization = %q", got)
			}
			if got := requests[0].Header.Get("X-Claude-Code-Session-Id"); got != "" {
				t.Fatalf("Claude credential-derived session identity survived final transport = %q", got)
			}
			if got := wireHeaderValue(requests[0].Header, "X-App"); (got == "cli") != (testCase.registrationToken == "") {
				t.Fatalf("Claude upstream X-App = %q, want pinned executor identity header", got)
			}
			if got := wireHeaderValue(requests[0].Header, "Anthropic-Beta"); strings.Contains(got, "claude-code-20250219") != (testCase.registrationToken == "") {
				t.Fatalf("Claude upstream Anthropic-Beta = %q, want pinned executor Claude Code identity beta", got)
			}
			assertNoRuntimeStateFiles(t, cfg.RuntimeDir)
		})
	}
}

func TestPinnedSDKClaudeStreamingAndCountTokensUseFinalLeaseAfterExecutorShaping(t *testing.T) {
	testCases := []struct {
		name                   string
		path                   string
		body                   string
		leaseToken             string
		leaseAppHeader         string
		wantUpstreamPath       string
		wantUpstreamAccept     string
		wantStream             bool
		wantDownstreamFragment string
	}{
		{
			name: "streaming messages",
			path: "/v1/messages",
			body: `{
				"model":"claude-sonnet-4-6",
				"max_tokens":16,
				"stream":true,
				"messages":[{"role":"user","content":"hello"}],
				"tools":[{
					"name":"bash",
					"description":"fixture",
					"input_schema":{"type":"object","properties":{}}
				}]
			}`,
			leaseToken:             "claude-stream-current",
			leaseAppHeader:         "current-stream-app",
			wantUpstreamPath:       "/v1/messages",
			wantUpstreamAccept:     "application/json",
			wantStream:             true,
			wantDownstreamFragment: `"type":"message_stop"`,
		},
		{
			name: "count tokens",
			path: "/v1/messages/count_tokens",
			body: `{
				"model":"claude-sonnet-4-6",
				"messages":[{"role":"user","content":"hello"}],
				"tools":[{
					"name":"bash",
					"description":"fixture",
					"input_schema":{"type":"object","properties":{}}
				}]
			}`,
			leaseToken:             "claude-count-current",
			leaseAppHeader:         "current-count-app",
			wantUpstreamPath:       "/v1/messages/count_tokens",
			wantUpstreamAccept:     "application/json",
			wantDownstreamFragment: `"input_tokens":7`,
		},
	}

	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			cfg := Config{
				Host:             "127.0.0.1",
				Port:             reserveLoopbackPort(t),
				DownstreamBearer: "downstream-session-bearer",
				RuntimeDir:       t.TempDir(),
				AuthEntries: []AuthEntry{
					testAuthEntry("claude", ProviderClaude, "anthropic-upstream"),
				},
				Protocols: []ProviderProtocol{ProtocolAnthropic},
			}
			broker := &sequenceBroker{leases: []RequestAuthHeaders{validLease(
				testCase.leaseToken,
				map[string]string{"X-App": testCase.leaseAppHeader},
			)}}
			upstream := &protocolFixtureRoundTripper{}
			gateway, err := newGatewayForConformance(
				cfg,
				testRuntimeIdentity(),
				broker,
				upstream,
				func(auth *coreauth.Auth) {
					auth.Metadata["access_token"] = "sk-ant-oat01-stale-registration-token"
				},
			)
			if err != nil {
				t.Fatalf("newGatewayForConformance() error = %v", err)
			}
			cancel, runResult := runGateway(t, gateway)
			defer stopGateway(t, cancel, runResult)
			_ = awaitManagedHealthIdentity(t, cfg)

			response := postJSON(t, cfg, testCase.path, testCase.body)
			responseBody := readResponse(t, response)
			_ = response.Body.Close()
			if response.StatusCode != http.StatusOK {
				t.Fatalf("downstream status = %d, body=%s", response.StatusCode, responseBody)
			}

			purposes := broker.purposes()
			if len(purposes) != 1 || purposes[0] != testPurpose("anthropic-upstream") {
				t.Fatalf("request-auth lookups = %#v, want exactly one anthropic-upstream lookup", purposes)
			}
			requests := upstream.requests()
			if len(requests) != 1 {
				t.Fatalf("upstream effects = %d, want exactly 1", len(requests))
			}
			request := requests[0]
			if request.URL.Path != testCase.wantUpstreamPath || request.URL.RawQuery != "beta=true" {
				t.Fatalf("upstream URL = %q, want path %q with beta=true", request.URL.String(), testCase.wantUpstreamPath)
			}
			if got := request.Header.Get("Authorization"); got != "Bearer "+testCase.leaseToken {
				t.Fatalf("final Authorization = %q, want current request-auth lease", got)
			}
			if got := request.Header.Get("X-App"); got != testCase.leaseAppHeader {
				t.Fatalf("final X-App = %q, want current request-auth lease header %q", got, testCase.leaseAppHeader)
			}
			if got := request.Header.Get("X-Api-Key"); got != "" {
				t.Fatalf("registration-time X-Api-Key survived final transport = %q", got)
			}
			if got := request.Header.Get("X-Claude-Code-Session-Id"); got != "" {
				t.Fatalf("registration-time Claude session identity survived final transport = %q", got)
			}
			if got := wireHeaderValue(request.Header, "Anthropic-Beta"); !strings.Contains(got, "claude-code-20250219") {
				t.Fatalf("Anthropic-Beta = %q, want pinned Claude executor shaping", got)
			}
			if got := request.Header.Get("Accept"); got != testCase.wantUpstreamAccept {
				t.Fatalf("upstream Accept = %q, want %q", got, testCase.wantUpstreamAccept)
			}

			var upstreamBody struct {
				Stream bool `json:"stream"`
				Tools  []struct {
					Name         string         `json:"name"`
					CacheControl map[string]any `json:"cache_control"`
				} `json:"tools"`
			}
			if errDecode := json.NewDecoder(request.Body).Decode(&upstreamBody); errDecode != nil {
				t.Fatalf("decode Claude upstream body: %v", errDecode)
			}
			if upstreamBody.Stream != testCase.wantStream {
				t.Fatalf("upstream stream = %v, want %v", upstreamBody.Stream, testCase.wantStream)
			}
			if len(upstreamBody.Tools) != 1 || upstreamBody.Tools[0].Name != "bash" {
				t.Fatalf("upstream tools = %#v, want preserved caller tool name", upstreamBody.Tools)
			}
			if testCase.wantStream && upstreamBody.Tools[0].CacheControl["type"] != "ephemeral" {
				t.Fatalf("streaming tool cache_control = %#v, want pinned executor injection", upstreamBody.Tools[0].CacheControl)
			}
			if !strings.Contains(responseBody, testCase.wantDownstreamFragment) {
				t.Fatalf("downstream body omitted %q: %s", testCase.wantDownstreamFragment, responseBody)
			}
			assertNoRuntimeStateFiles(t, cfg.RuntimeDir)
		})
	}
}

func TestPinnedSDKDoesNotReplayOrCoolDownManagedEntry(t *testing.T) {
	port := reserveLoopbackPort(t)
	cfg := Config{
		Host:             "127.0.0.1",
		Port:             port,
		DownstreamBearer: "downstream-session-bearer",
		RuntimeDir:       t.TempDir(),
		AuthEntries: []AuthEntry{
			testAuthEntry("codex", ProviderCodex, "openai-upstream"),
		},
		Protocols: []ProviderProtocol{ProtocolOpenAIResponses},
	}
	broker := &sequenceBroker{leases: []RequestAuthHeaders{
		validLease("member-a", map[string]string{"Chatgpt-Account-Id": "account-a"}),
		validLease("member-b", map[string]string{"Chatgpt-Account-Id": "account-b"}),
		validLease("member-c", map[string]string{"Chatgpt-Account-Id": "account-c"}),
	}}
	upstream := &protocolFixtureRoundTripper{statuses: []int{
		http.StatusTooManyRequests,
		http.StatusForbidden,
		http.StatusOK,
	}}
	gateway, err := NewGateway(cfg, testRuntimeIdentity(), broker, upstream)
	if err != nil {
		t.Fatalf("NewGateway() error = %v", err)
	}
	cancel, runResult := runGateway(t, gateway)
	defer stopGateway(t, cancel, runResult)
	_ = awaitManagedHealthIdentity(t, cfg)

	wantStatuses := []int{http.StatusTooManyRequests, http.StatusForbidden, http.StatusOK}
	for i, want := range wantStatuses {
		response := postJSON(t, cfg, "/v1/responses", `{"model":"gpt-6.1-sol","input":"hello"}`)
		if response.StatusCode != want {
			t.Fatalf("request %d downstream status = %d, want %d; body=%s", i+1, response.StatusCode, want, readResponse(t, response))
		}
		_ = response.Body.Close()
		if got := len(upstream.requests()); got != i+1 {
			t.Fatalf("after request %d upstream effects = %d, want exactly %d", i+1, got, i+1)
		}
	}

	requests := upstream.requests()
	for i, want := range []string{"account-a", "account-b", "account-c"} {
		if got := requests[i].Header.Get("Chatgpt-Account-Id"); got != want {
			t.Fatalf("request %d account identity = %q, want %q", i+1, got, want)
		}
	}
	assertNoRuntimeStateFiles(t, cfg.RuntimeDir)
}

// The pool moves on to its next account. The gateway keeps one entry for the whole pool, so a used-up
// account must not hold back the request that follows it.
func TestPinnedSDKSendsTheNextAccountsRequestAfterAUsedUpSubscription(t *testing.T) {
	cfg := Config{
		Host:             "127.0.0.1",
		Port:             reserveLoopbackPort(t),
		DownstreamBearer: "downstream-session-bearer",
		RuntimeDir:       t.TempDir(),
		AuthEntries:      []AuthEntry{testAuthEntry("codex", ProviderCodex, "openai-upstream")},
		Protocols:        []ProviderProtocol{ProtocolOpenAIResponses},
	}
	broker := &sequenceBroker{leases: []RequestAuthHeaders{
		validLease("member-a", map[string]string{"Chatgpt-Account-Id": "account-a"}),
		validLease("member-b", map[string]string{"Chatgpt-Account-Id": "account-b"}),
	}}
	fixture := &protocolFixtureRoundTripper{}
	upstream := roundTripFunc(func(request *http.Request) (*http.Response, error) {
		response, err := fixture.RoundTrip(request)
		if err != nil || request.Header.Get("Chatgpt-Account-Id") != "account-a" {
			return response, err
		}
		_ = response.Body.Close()
		return &http.Response{StatusCode: http.StatusTooManyRequests, Request: request,
			Header: http.Header{"Content-Type": {"application/json"}},
			Body: io.NopCloser(strings.NewReader(fmt.Sprintf(
				`{"error":{"type":"usage_limit_reached","message":"The usage limit has been reached","plan_type":"pro","resets_at":%d,"resets_in_seconds":3600}}`,
				time.Now().Add(time.Hour).Unix())))}, nil
	})
	gateway, err := NewGateway(cfg, testRuntimeIdentity(), broker, upstream)
	if err != nil {
		t.Fatalf("NewGateway() error = %v", err)
	}
	cancel, runResult := runGateway(t, gateway)
	defer stopGateway(t, cancel, runResult)
	_ = awaitManagedHealthIdentity(t, cfg)

	for i, want := range []int{http.StatusTooManyRequests, http.StatusOK} {
		response := postJSON(t, cfg, "/v1/responses", `{"model":"gpt-6.1-sol","stream":true,"input":"hello"}`)
		body := readResponse(t, response)
		if response.StatusCode != want || len(fixture.requests()) != i+1 {
			t.Fatalf("request %d: status %d after %d vendor requests, want %d after %d; body=%s",
				i+1, response.StatusCode, len(fixture.requests()), want, i+1, body)
		}
	}
}

func TestPinnedSDKComposesOneLeafCurrentnessRetryWithoutManagerOrBootstrapReplay(t *testing.T) {
	testCases := []struct {
		name               string
		body               string
		upstreamStatuses   []int
		upstreamBodyErrors []error
		wantStatus         int
		wantEffects        int
		wantReports        int
	}{
		{
			name:             "current material change succeeds on one leaf retry",
			body:             `{"model":"gpt-6.1-sol","input":"hello"}`,
			upstreamStatuses: []int{http.StatusUnauthorized, http.StatusOK, http.StatusOK},
			wantStatus:       http.StatusOK,
			wantEffects:      2,
			wantReports:      1,
		},
		{
			name:             "repeated unauthorized response stops after two total effects",
			body:             `{"model":"gpt-6.1-sol","input":"hello"}`,
			upstreamStatuses: []int{http.StatusUnauthorized, http.StatusUnauthorized, http.StatusOK},
			wantStatus:       http.StatusUnauthorized,
			wantEffects:      2,
			wantReports:      2,
		},
		{
			name:               "pre-payload streaming failure has no hidden bootstrap replay",
			body:               `{"model":"gpt-6.1-sol","stream":true,"input":"hello"}`,
			upstreamStatuses:   []int{http.StatusOK, http.StatusOK},
			upstreamBodyErrors: []error{io.ErrUnexpectedEOF, nil},
			wantStatus:         http.StatusInternalServerError,
			wantEffects:        1,
			wantReports:        0,
		},
	}

	for _, tc := range testCases {
		t.Run(tc.name, func(t *testing.T) {
			port := reserveLoopbackPort(t)
			cfg := Config{
				Host:             "127.0.0.1",
				Port:             port,
				DownstreamBearer: "downstream-session-bearer",
				RuntimeDir:       t.TempDir(),
				AuthEntries: []AuthEntry{
					testAuthEntry("codex", ProviderCodex, "openai-upstream"),
				},
				Protocols: []ProviderProtocol{ProtocolOpenAIResponses},
			}
			leases := []RequestAuthHeaders{
				validLease("member-a", map[string]string{"Chatgpt-Account-Id": "account-header-a"}),
				validLease("member-b", map[string]string{"Chatgpt-Account-Id": "account-header-b"}),
				validLease("member-c-must-not-be-used", map[string]string{"Chatgpt-Account-Id": "account-header-c"}),
			}
			leases[0].CredentialContext.Account.AccountID = "account-a"
			leases[0].CredentialContext.CredentialRevision = "csr_0123456789ABCDEFGHJKMNPQRS"
			leases[1].CredentialContext.Account.AccountID = "account-b"
			leases[1].CredentialContext.CredentialRevision = "csr_1123456789ABCDEFGHJKMNPQRS"
			leases[2].CredentialContext.Account.AccountID = "account-c"
			leases[2].CredentialContext.CredentialRevision = "csr_2123456789ABCDEFGHJKMNPQRS"

			broker := &sequenceBroker{
				leases: leases,
				authOutcomes: []RequestAuthFailureOutcome{
					{Status: FailureStatusCurrentChanged},
					{Status: FailureStatusCurrentChanged},
					{Status: FailureStatusCurrentChanged},
				},
			}
			upstream := &protocolFixtureRoundTripper{
				statuses:   tc.upstreamStatuses,
				bodyErrors: tc.upstreamBodyErrors,
			}
			gateway, err := NewGateway(cfg, testRuntimeIdentity(), broker, upstream)
			if err != nil {
				t.Fatalf("NewGateway() error = %v", err)
			}
			cancel, runResult := runGateway(t, gateway)
			defer stopGateway(t, cancel, runResult)
			_ = awaitManagedHealthIdentity(t, cfg)

			response := postJSON(t, cfg, "/v1/responses", tc.body)
			responseBody := readResponse(t, response)
			_ = response.Body.Close()
			if response.StatusCode != tc.wantStatus {
				t.Fatalf(
					"downstream status = %d, want %d; body=%s",
					response.StatusCode,
					tc.wantStatus,
					responseBody,
				)
			}

			purposes := broker.purposes()
			if len(purposes) != tc.wantEffects {
				t.Fatalf("request-auth lookups = %d, want exactly %d", len(purposes), tc.wantEffects)
			}
			wantPurpose := testPurpose("openai-upstream")
			for i, purpose := range purposes {
				if purpose != wantPurpose {
					t.Fatalf("request-auth lookup %d purpose = %#v, want %#v", i+1, purpose, wantPurpose)
				}
			}

			broker.mu.Lock()
			authFailures := append([]ConnectedAccountAuthFailureRequest(nil), broker.authFailures...)
			broker.mu.Unlock()
			if len(authFailures) != tc.wantReports {
				t.Fatalf("auth-failure reports = %d, want exactly %d", len(authFailures), tc.wantReports)
			}
			for i, failure := range authFailures {
				if failure.CredentialContext.Account.AccountID != leases[i].CredentialContext.Account.AccountID ||
					failure.CredentialContext.CredentialRevision != leases[i].CredentialContext.CredentialRevision {
					t.Fatalf(
						"auth-failure report %d credential context = %#v, want account %q revision %q",
						i+1,
						failure.CredentialContext,
						leases[i].CredentialContext.Account.AccountID,
						leases[i].CredentialContext.CredentialRevision,
					)
				}
				evidence := failure.NormalizedFailure.Evidence
				if failure.NormalizedFailure.Class != "authentication" ||
					evidence.HTTPStatus == nil ||
					*evidence.HTTPStatus != http.StatusUnauthorized {
					t.Fatalf("auth-failure report %d = %#v, want normalized HTTP 401 authentication", i+1, failure)
				}
			}

			requests := upstream.requests()
			if len(requests) != tc.wantEffects {
				t.Fatalf("upstream effects = %d, want exactly %d", len(requests), tc.wantEffects)
			}
			wantAuthorization := []string{"Bearer member-a", "Bearer member-b"}
			wantAccountHeader := []string{"account-header-a", "account-header-b"}
			for i, request := range requests {
				if got := request.Header.Get("Authorization"); got != wantAuthorization[i] {
					t.Fatalf("upstream request %d Authorization = %q, want %q", i+1, got, wantAuthorization[i])
				}
				if got := request.Header.Get("Chatgpt-Account-Id"); got != wantAccountHeader[i] {
					t.Fatalf("upstream request %d account header = %q, want %q", i+1, got, wantAccountHeader[i])
				}
			}
			assertNoRuntimeStateFiles(t, cfg.RuntimeDir)
		})
	}
}

func TestPinnedSDKManagedRetryConfigurationRemainsInert(t *testing.T) {
	cfg := managedSDKConfig(Config{})
	if cfg.RequestRetry != 0 {
		t.Fatalf("managed RequestRetry = %d, want 0", cfg.RequestRetry)
	}
	if cfg.Streaming.BootstrapRetries != 0 {
		t.Fatalf("managed streaming BootstrapRetries = %d, want 0", cfg.Streaming.BootstrapRetries)
	}
	if got := sdkhandlers.StreamingBootstrapRetries(&cfg.SDKConfig); got != 0 {
		t.Fatalf("resolved managed streaming bootstrap retries = %d, want 0", got)
	}
	if got := sdkhandlers.StreamingBootstrapRetries(nil); got != 0 {
		t.Fatalf("pinned SDK default streaming bootstrap retries = %d, want 0", got)
	}
}

func TestPinnedSDKKeepsDownstreamBearerSeparateFromBrokerCapabilityAndOtherSessions(t *testing.T) {
	port := reserveLoopbackPort(t)
	cfg := Config{
		Host:             "127.0.0.1",
		Port:             port,
		DownstreamBearer: "downstream-session-a",
		RuntimeDir:       t.TempDir(),
		AuthEntries: []AuthEntry{
			testAuthEntry("codex", ProviderCodex, "openai-upstream"),
		},
		Protocols: []ProviderProtocol{ProtocolOpenAIResponses},
	}
	broker := &sequenceBroker{leases: []RequestAuthHeaders{
		validLease("current-upstream", nil),
	}}
	upstream := &protocolFixtureRoundTripper{}
	gateway, err := NewGateway(cfg, testRuntimeIdentity(), broker, upstream)
	if err != nil {
		t.Fatalf("NewGateway() error = %v", err)
	}
	cancel, runResult := runGateway(t, gateway)
	defer stopGateway(t, cancel, runResult)
	_ = awaitManagedHealthIdentity(t, cfg)

	for _, unauthorized := range []string{
		"wrapper-to-daemon-capability",
		"downstream-session-b",
	} {
		response := postJSONWithBearer(
			t,
			cfg,
			"/v1/responses",
			`{"model":"gpt-6.1-sol","input":"must stay session scoped"}`,
			unauthorized,
		)
		if response.StatusCode < http.StatusBadRequest {
			t.Fatalf("unauthorized bearer %q status = %d", unauthorized, response.StatusCode)
		}
		_ = response.Body.Close()
	}
	if got := len(broker.purposes()); got != 0 {
		t.Fatalf("unauthorized downstream requests reached broker %d times", got)
	}
	if got := len(upstream.requests()); got != 0 {
		t.Fatalf("unauthorized downstream requests caused %d upstream effects", got)
	}

	response := postJSON(
		t,
		cfg,
		"/v1/responses",
		`{"model":"gpt-6.1-sol","input":"authorized session request"}`,
	)
	if response.StatusCode != http.StatusOK {
		t.Fatalf("authorized downstream status = %d, body=%s", response.StatusCode, readResponse(t, response))
	}
	_ = response.Body.Close()
	if got := len(broker.purposes()); got != 1 {
		t.Fatalf("authorized downstream request broker lookups = %d, want 1", got)
	}
	if got := len(upstream.requests()); got != 1 {
		t.Fatalf("authorized downstream request upstream effects = %d, want 1", got)
	}
}

func TestPinnedSDKWrapperIngressAcceptsOnlyExactSingleBearerBeforeSDKAuth(t *testing.T) {
	port := reserveLoopbackPort(t)
	cfg := Config{
		Host:             "127.0.0.1",
		Port:             port,
		DownstreamBearer: "downstream-session-bearer",
		RuntimeDir:       t.TempDir(),
		AuthEntries: []AuthEntry{
			testAuthEntry("codex", ProviderCodex, "openai-upstream"),
		},
		Protocols: []ProviderProtocol{ProtocolOpenAIResponses},
	}
	broker := &sequenceBroker{leases: []RequestAuthHeaders{validLease("current-upstream", nil)}}
	upstream := &protocolFixtureRoundTripper{}
	gateway, err := NewGateway(cfg, testRuntimeIdentity(), broker, upstream)
	if err != nil {
		t.Fatalf("NewGateway() error = %v", err)
	}
	cancel, runResult := runGateway(t, gateway)
	defer stopGateway(t, cancel, runResult)
	_ = awaitManagedHealthIdentity(t, cfg)
	headRequest, errRequest := http.NewRequest(
		http.MethodHead,
		fmt.Sprintf("http://%s:%d/healthz", cfg.Host, cfg.Port),
		nil,
	)
	if errRequest != nil {
		t.Fatalf("create health request: %v", errRequest)
	}
	headResponse, errRequest := http.DefaultClient.Do(headRequest)
	if errRequest != nil {
		t.Fatalf("health request: %v", errRequest)
	}
	_ = headResponse.Body.Close()
	if headResponse.StatusCode != http.StatusOK {
		t.Fatalf("unauthenticated HEAD health status = %d, want 200", headResponse.StatusCode)
	}

	doModelRequest := func(t *testing.T, path string, authorizations []string, headers http.Header) *http.Response {
		t.Helper()
		request, errRequest := http.NewRequest(
			http.MethodPost,
			fmt.Sprintf("http://%s:%d%s", cfg.Host, cfg.Port, path),
			strings.NewReader(`{"model":"gpt-6.1-sol","input":"must remain at wrapper ingress"}`),
		)
		if errRequest != nil {
			t.Fatalf("create downstream request: %v", errRequest)
		}
		request.Header.Set("Content-Type", "application/json")
		for _, authorization := range authorizations {
			request.Header.Add("Authorization", authorization)
		}
		for name, values := range headers {
			for _, value := range values {
				request.Header.Add(name, value)
			}
		}
		response, errRequest := http.DefaultClient.Do(request)
		if errRequest != nil {
			t.Fatalf("downstream request: %v", errRequest)
		}
		return response
	}

	for _, testCase := range []struct {
		name           string
		path           string
		authorizations []string
		headers        http.Header
	}{
		{
			name:    "Google API key header",
			path:    "/v1/responses",
			headers: http.Header{"X-Goog-Api-Key": {cfg.DownstreamBearer}},
		},
		{
			name:    "Anthropic API key header",
			path:    "/v1/responses",
			headers: http.Header{"X-Api-Key": {cfg.DownstreamBearer}},
		},
		{
			name: "key query credential",
			path: "/v1/responses?key=" + cfg.DownstreamBearer,
		},
		{
			name: "auth token query credential",
			path: "/v1/responses?auth_token=" + cfg.DownstreamBearer,
		},
		{
			name:           "case-insensitive bearer scheme",
			path:           "/v1/responses",
			authorizations: []string{"bearer " + cfg.DownstreamBearer},
		},
		{
			name:           "bare authorization credential",
			path:           "/v1/responses",
			authorizations: []string{cfg.DownstreamBearer},
		},
		{
			name:           "authorization extra whitespace after scheme",
			path:           "/v1/responses",
			authorizations: []string{"Bearer  " + cfg.DownstreamBearer},
		},
		{
			name:           "multiple authorization headers",
			path:           "/v1/responses",
			authorizations: []string{"Bearer " + cfg.DownstreamBearer, "Bearer another-credential"},
		},
		{
			name:           "valid bearer plus alternate header",
			path:           "/v1/responses",
			authorizations: []string{"Bearer " + cfg.DownstreamBearer},
			headers:        http.Header{"X-Goog-Api-Key": {cfg.DownstreamBearer}},
		},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			response := doModelRequest(t, testCase.path, testCase.authorizations, testCase.headers)
			body := readResponse(t, response)
			_ = response.Body.Close()
			if response.StatusCode != http.StatusUnauthorized {
				t.Fatalf("status = %d, want 401", response.StatusCode)
			}
			if strings.Contains(body, cfg.DownstreamBearer) {
				t.Fatalf("unauthorized response exposed downstream bearer: %q", body)
			}
		})
	}
	if got := len(broker.purposes()); got != 0 {
		t.Fatalf("non-canonical downstream credentials reached request-auth broker %d times", got)
	}
	if got := len(upstream.requests()); got != 0 {
		t.Fatalf("non-canonical downstream credentials caused %d upstream effects", got)
	}

	managementRequest, errRequest := http.NewRequest(
		http.MethodGet,
		fmt.Sprintf("http://%s:%d/v0/management/config?key=%s", cfg.Host, cfg.Port, cfg.DownstreamBearer),
		nil,
	)
	if errRequest != nil {
		t.Fatalf("create management request: %v", errRequest)
	}
	managementResponse, errRequest := http.DefaultClient.Do(managementRequest)
	if errRequest != nil {
		t.Fatalf("management request: %v", errRequest)
	}
	_ = managementResponse.Body.Close()
	if managementResponse.StatusCode != http.StatusNotFound {
		t.Fatalf("management status = %d, want 404 before authentication", managementResponse.StatusCode)
	}

	response := doModelRequest(
		t,
		"/v1/responses",
		[]string{"Bearer " + cfg.DownstreamBearer},
		nil,
	)
	if response.StatusCode != http.StatusOK {
		t.Fatalf("exact bearer downstream status = %d, body=%s", response.StatusCode, readResponse(t, response))
	}
	_ = response.Body.Close()
	if got := len(broker.purposes()); got != 1 {
		t.Fatalf("exact bearer request-auth broker lookups = %d, want 1", got)
	}
	if got := len(upstream.requests()); got != 1 {
		t.Fatalf("exact bearer upstream effects = %d, want 1", got)
	}
}

func TestPinnedSDKPreservesStreamingToolsAndDownstreamWebsocketOverFinalTransport(t *testing.T) {
	port := reserveLoopbackPort(t)
	cfg := Config{
		Host:             "127.0.0.1",
		Port:             port,
		DownstreamBearer: "downstream-session-bearer",
		RuntimeDir:       t.TempDir(),
		AuthEntries: []AuthEntry{
			testAuthEntry("codex", ProviderCodex, "openai-upstream"),
		},
		Protocols: []ProviderProtocol{ProtocolOpenAIResponses},
	}
	cfg.ConsumerAccessPath = filepath.Join(cfg.RuntimeDir, "consumers.json")
	streamCapabilityPath, websocketCapabilityPath := filepath.Join(cfg.RuntimeDir, "stream.json"), filepath.Join(cfg.RuntimeDir, "websocket.json")
	writeConsumerAccess(t, cfg.ConsumerAccessPath,
		map[string]any{"token": testCapability(91), "capabilityPath": streamCapabilityPath, "purposes": []QualifiedPurpose{testPurpose("openai-upstream")}},
		map[string]any{"token": testCapability(92), "capabilityPath": websocketCapabilityPath, "purposes": []QualifiedPurpose{testPurpose("openai-upstream")}},
	)
	broker := &sequenceBroker{leases: []RequestAuthHeaders{
		validLease("stream-member", map[string]string{"Chatgpt-Account-Id": "stream-account"}),
		validLease("websocket-member", map[string]string{"Chatgpt-Account-Id": "websocket-account"}),
	}}
	upstream := &protocolFixtureRoundTripper{}
	gateway, err := NewGateway(cfg, testRuntimeIdentity(), broker, upstream)
	if err != nil {
		t.Fatalf("NewGateway() error = %v", err)
	}
	cancel, runResult := runGateway(t, gateway)
	defer stopGateway(t, cancel, runResult)
	_ = awaitManagedHealthIdentity(t, cfg)

	consumerConfig := cfg
	consumerConfig.DownstreamBearer = testCapability(91)
	streamResponse := postJSON(t, consumerConfig, "/v1/responses", `{
		"model":"gpt-6.1-sol",
		"stream":true,
		"input":"use the tool",
		"tools":[{
			"type":"function",
			"name":"fixture_tool",
			"description":"fixture",
			"parameters":{"type":"object","properties":{}}
		}]
	}`)
	if streamResponse.StatusCode != http.StatusOK {
		t.Fatalf("stream status = %d, body=%s", streamResponse.StatusCode, readResponse(t, streamResponse))
	}
	streamBody := readResponse(t, streamResponse)
	_ = streamResponse.Body.Close()
	if !strings.Contains(streamBody, `"type":"response.completed"`) {
		t.Fatalf("stream omitted terminal event: %s", streamBody)
	}

	headers := http.Header{"Authorization": {"Bearer " + testCapability(92)}}
	connection, response, err := websocket.DefaultDialer.Dial(
		fmt.Sprintf("ws://%s:%d/v1/responses", cfg.Host, cfg.Port),
		headers,
	)
	if err != nil {
		if response != nil {
			t.Fatalf("dial downstream websocket: %v (status %d)", err, response.StatusCode)
		}
		t.Fatalf("dial downstream websocket: %v", err)
	}
	defer connection.Close()
	if err := connection.SetReadDeadline(time.Now().Add(5 * time.Second)); err != nil {
		t.Fatal(err)
	}
	if err := connection.WriteMessage(websocket.TextMessage, []byte(
		`{"type":"response.create","model":"gpt-6.1-sol","input":[{"type":"message","role":"user","content":"hello"}]}`,
	)); err != nil {
		t.Fatalf("write downstream websocket: %v", err)
	}
	_, websocketPayload, err := connection.ReadMessage()
	if err != nil {
		t.Fatalf("read downstream websocket: %v", err)
	}
	if !strings.Contains(string(websocketPayload), `"type":"response.completed"`) {
		t.Fatalf("downstream websocket terminal payload = %s", websocketPayload)
	}

	requests := upstream.requests()
	if len(requests) != 2 {
		t.Fatalf("upstream requests = %d, want streaming HTTP and websocket-over-SSE", len(requests))
	}
	firstBody, err := io.ReadAll(requests[0].Body)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(firstBody), `"name":"fixture_tool"`) {
		t.Fatalf("executor-shaped upstream request omitted tool: %s", firstBody)
	}
	if got := requests[0].Header.Get("Authorization"); got != "Bearer stream-member" {
		t.Fatalf("streaming Authorization = %q", got)
	}
	if got := requests[1].Header.Get("Authorization"); got != "Bearer websocket-member" {
		t.Fatalf("websocket-over-SSE Authorization = %q", got)
	}
}

func TestPinnedSDKPropagatesDownstreamCancellationToFinalTransport(t *testing.T) {
	port := reserveLoopbackPort(t)
	cfg := Config{
		Host:             "127.0.0.1",
		Port:             port,
		DownstreamBearer: "downstream-session-bearer",
		RuntimeDir:       t.TempDir(),
		AuthEntries: []AuthEntry{
			testAuthEntry("codex", ProviderCodex, "openai-upstream"),
		},
		Protocols: []ProviderProtocol{ProtocolOpenAIResponses},
	}
	broker := &sequenceBroker{leases: []RequestAuthHeaders{validLease("cancel-member", nil)}}
	upstream := &cancellationRoundTripper{
		started:  make(chan struct{}),
		canceled: make(chan struct{}),
	}
	gateway, err := NewGateway(cfg, testRuntimeIdentity(), broker, upstream)
	if err != nil {
		t.Fatalf("NewGateway() error = %v", err)
	}
	cancelGateway, runResult := runGateway(t, gateway)
	defer stopGateway(t, cancelGateway, runResult)
	_ = awaitManagedHealthIdentity(t, cfg)

	requestContext, cancelRequest := context.WithCancel(context.Background())
	request, err := http.NewRequestWithContext(
		requestContext,
		http.MethodPost,
		fmt.Sprintf("http://%s:%d/v1/responses", cfg.Host, cfg.Port),
		strings.NewReader(`{"model":"gpt-6.1-sol","input":"cancel me"}`),
	)
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+cfg.DownstreamBearer)
	clientResult := make(chan error, 1)
	go func() {
		response, errDo := http.DefaultClient.Do(request)
		if response != nil {
			_ = response.Body.Close()
		}
		clientResult <- errDo
	}()
	select {
	case <-upstream.started:
	case <-time.After(5 * time.Second):
		t.Fatal("final transport did not start")
	}
	cancelRequest()
	select {
	case <-upstream.canceled:
	case <-time.After(5 * time.Second):
		t.Fatal("downstream cancellation did not reach final transport")
	}
	select {
	case err := <-clientResult:
		if err == nil {
			t.Fatal("canceled downstream request returned no error")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("canceled downstream request did not finish")
	}
}

func validLease(token string, headers map[string]string) RequestAuthHeaders {
	material := make(map[string]string, len(headers)+1)
	if token != "" {
		material["Authorization"] = "Bearer " + token
	}
	for name, value := range headers {
		material[name] = value
	}
	return RequestAuthHeaders{
		Headers: material,
		Facts:   map[string]any{},
		CredentialContext: RequestAuthCredentialContext{
			Account: QualifiedAccountRef{
				Service:   ContributionIdentity{PluginID: "happier.connected-service.openai", LocalID: "account"},
				AccountID: "account-fixture",
			},
			CredentialRevision: "csr_0123456789ABCDEFGHJKMNPQRS",
		},
	}
}

func reserveLoopbackPort(t *testing.T) int {
	t.Helper()
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("reserve loopback port: %v", err)
	}
	port := listener.Addr().(*net.TCPAddr).Port
	if err := listener.Close(); err != nil {
		t.Fatalf("release loopback port: %v", err)
	}
	return port
}

func runGateway(t *testing.T, gateway *Gateway) (context.CancelFunc, <-chan error) {
	t.Helper()
	t.Cleanup(func() {
		coreauth.SetQuotaCooldownDisabled(false)
		coreauth.SetTransientErrorCooldownSeconds(0)
	})
	ctx, cancel := context.WithCancel(context.Background())
	result := make(chan error, 1)
	go func() { result <- gateway.Run(ctx) }()
	return cancel, result
}

func stopGateway(t *testing.T, cancel context.CancelFunc, result <-chan error) {
	t.Helper()
	cancel()
	select {
	case err := <-result:
		if err != nil && !errorsIsContextCancellation(err) {
			t.Fatalf("gateway Run() after cancellation = %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("gateway did not stop after cancellation")
	}
}

func errorsIsContextCancellation(err error) bool {
	return err == context.Canceled || strings.Contains(err.Error(), context.Canceled.Error())
}

func awaitManagedHealthIdentity(t *testing.T, cfg Config) ManagedHealthIdentity {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		response, err := http.Get(fmt.Sprintf(
			"http://%s:%d/healthz",
			cfg.Host,
			cfg.Port,
		))
		if err == nil {
			_ = response.Body.Close()
			if response.StatusCode == http.StatusOK {
				return getManagedHealthIdentity(t, cfg)
			}
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("managed health did not become ready")
	return ManagedHealthIdentity{}
}

func postJSON(t *testing.T, cfg Config, path, body string) *http.Response {
	return postJSONWithBearer(t, cfg, path, body, cfg.DownstreamBearer)
}

func postJSONWithBearer(
	t *testing.T,
	cfg Config,
	path string,
	body string,
	bearer string,
) *http.Response {
	t.Helper()
	request, err := http.NewRequest(http.MethodPost, fmt.Sprintf("http://%s:%d%s", cfg.Host, cfg.Port, path), strings.NewReader(body))
	if err != nil {
		t.Fatalf("create downstream request: %v", err)
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+bearer)
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatalf("downstream request: %v", err)
	}
	return response
}

func readResponse(t *testing.T, response *http.Response) string {
	t.Helper()
	body, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatalf("read response: %v", err)
	}
	return string(body)
}

func assertStrictSurface(t *testing.T, cfg Config, method, path string) {
	t.Helper()
	request, err := http.NewRequest(method, fmt.Sprintf("http://%s:%d%s", cfg.Host, cfg.Port, path), nil)
	if err != nil {
		t.Fatalf("create strict-surface request: %v", err)
	}
	request.Header.Set("Authorization", "Bearer "+cfg.DownstreamBearer)
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatalf("strict-surface request: %v", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusNotFound {
		t.Fatalf("%s %s status = %d, want 404", method, path, response.StatusCode)
	}
}

func catalogContains(catalog []CatalogModel, provider Provider, id string) bool {
	for _, model := range catalog {
		if model.Provider == provider && model.ID == id {
			return true
		}
	}
	return false
}

func getStrictOpenAIModelCatalog(t *testing.T, cfg Config) []map[string]json.RawMessage {
	t.Helper()
	request, err := http.NewRequest(
		http.MethodGet,
		fmt.Sprintf("http://%s:%d/v1/models", cfg.Host, cfg.Port),
		nil,
	)
	if err != nil {
		t.Fatalf("create model catalog request: %v", err)
	}
	request.Header.Set("Authorization", "Bearer "+cfg.DownstreamBearer)
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatalf("model catalog request: %v", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		t.Fatalf("model catalog status = %d, want 200", response.StatusCode)
	}

	var envelope map[string]json.RawMessage
	decoder := json.NewDecoder(response.Body)
	if errDecode := decoder.Decode(&envelope); errDecode != nil {
		t.Fatalf("decode model catalog: %v", errDecode)
	}
	if len(envelope) != 2 || envelope["object"] == nil || envelope["data"] == nil {
		t.Fatalf("model catalog envelope keys = %#v, want exact object/data", envelope)
	}
	var object string
	if errDecode := json.Unmarshal(envelope["object"], &object); errDecode != nil || object != "list" {
		t.Fatalf("model catalog object = %q, error = %v", object, errDecode)
	}
	var rows []map[string]json.RawMessage
	if errDecode := json.Unmarshal(envelope["data"], &rows); errDecode != nil {
		t.Fatalf("decode model catalog rows: %v", errDecode)
	}
	for i, row := range rows {
		for key := range row {
			switch key {
			case "id", "object", "created", "owned_by", "happier_connected_account_purposes":
			default:
				t.Fatalf("model catalog row %d has unexpected key %q", i, key)
			}
		}
		if len(row) < 3 || row["id"] == nil || row["object"] == nil || row["owned_by"] == nil {
			t.Fatalf("model catalog row %d keys = %#v, want id/object/owned_by and optional created", i, row)
		}
		var id, rowObject, ownedBy string
		if errDecode := json.Unmarshal(row["id"], &id); errDecode != nil || id == "" {
			t.Fatalf("model catalog row %d id = %q, error = %v", i, id, errDecode)
		}
		if errDecode := json.Unmarshal(row["object"], &rowObject); errDecode != nil || rowObject != "model" {
			t.Fatalf("model catalog row %d object = %q, error = %v", i, rowObject, errDecode)
		}
		if errDecode := json.Unmarshal(row["owned_by"], &ownedBy); errDecode != nil {
			t.Fatalf("model catalog row %d owned_by error = %v", i, errDecode)
		}
		if created := row["created"]; created != nil {
			var createdAt int64
			if errDecode := json.Unmarshal(created, &createdAt); errDecode != nil || createdAt <= 0 {
				t.Fatalf("model catalog row %d created = %d, error = %v", i, createdAt, errDecode)
			}
		}
	}
	return rows
}

func getManagedHealthIdentity(t *testing.T, cfg Config) ManagedHealthIdentity {
	t.Helper()
	response, err := http.Get(fmt.Sprintf(
		"http://%s:%d/healthz",
		cfg.Host,
		cfg.Port,
	))
	if err != nil {
		t.Fatalf("managed health request: %v", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		t.Fatalf("managed health status = %d, want 200", response.StatusCode)
	}
	if got := response.Header.Get("Content-Type"); got != "application/json; charset=utf-8" {
		t.Fatalf("managed health content type = %q", got)
	}
	decoder := json.NewDecoder(response.Body)
	decoder.DisallowUnknownFields()
	var identity ManagedHealthIdentity
	if err := decoder.Decode(&identity); err != nil {
		t.Fatalf("decode managed health identity: %v", err)
	}
	return identity
}

func assertCatalogMatchesRegisteredModels(
	t *testing.T,
	httpCatalog []map[string]json.RawMessage,
	registeredCatalog []CatalogModel,
) {
	t.Helper()
	expected := make(map[string]struct{}, len(registeredCatalog))
	for _, model := range registeredCatalog {
		expected[model.ID] = struct{}{}
	}
	seen := make(map[string]struct{}, len(httpCatalog))
	for i, row := range httpCatalog {
		var id string
		if err := json.Unmarshal(row["id"], &id); err != nil {
			t.Fatalf("decode HTTP catalog row %d id: %v", i, err)
		}
		if _, duplicate := seen[id]; duplicate {
			t.Fatalf("HTTP catalog duplicated model id %q", id)
		}
		seen[id] = struct{}{}
	}
	if len(seen) != len(expected) {
		t.Fatalf("HTTP catalog model count = %d, registered unique model count = %d", len(seen), len(expected))
	}
	for id := range expected {
		if _, exists := seen[id]; !exists {
			t.Fatalf("HTTP catalog omitted registered model %q", id)
		}
	}
}

func assertNoRuntimeStateFiles(t *testing.T, root string) {
	t.Helper()
	var files []string
	err := filepath.WalkDir(root, func(path string, entry os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !entry.IsDir() {
			files = append(files, path)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("walk runtime directory: %v", err)
	}
	if len(files) != 0 {
		t.Fatalf("managed runtime persisted files: %#v", files)
	}
}

type protocolFixtureRoundTripper struct {
	mu         sync.Mutex
	seen       []*http.Request
	statuses   []int
	bodyErrors []error
	toolCall   bool
}

type cancellationRoundTripper struct {
	started  chan struct{}
	canceled chan struct{}
}

func (t *cancellationRoundTripper) RoundTrip(request *http.Request) (*http.Response, error) {
	close(t.started)
	<-request.Context().Done()
	close(t.canceled)
	return nil, request.Context().Err()
}

func (f *protocolFixtureRoundTripper) RoundTrip(request *http.Request) (*http.Response, error) {
	body, err := io.ReadAll(request.Body)
	if err != nil {
		return nil, err
	}
	cloned := request.Clone(request.Context())
	cloned.Header = request.Header.Clone()
	cloned.Body = io.NopCloser(bytes.NewReader(body))

	f.mu.Lock()
	f.seen = append(f.seen, cloned)
	index := len(f.seen) - 1
	status := http.StatusOK
	if index < len(f.statuses) {
		status = f.statuses[index]
	}
	var bodyError error
	if index < len(f.bodyErrors) {
		bodyError = f.bodyErrors[index]
	}
	f.mu.Unlock()

	if status != http.StatusOK {
		return &http.Response{
			StatusCode: status,
			Header:     http.Header{"Content-Type": {"application/json"}},
			Body: io.NopCloser(strings.NewReader(fmt.Sprintf(
				`{"error":{"message":"fixture failure","type":"fixture","code":"fixture_%d"}}`,
				status,
			))),
			Request: request,
		}, nil
	}
	if f.toolCall && index == 0 {
		return &http.Response{
			StatusCode: http.StatusOK,
			Header:     http.Header{"Content-Type": {"text/event-stream"}},
			Body:       io.NopCloser(strings.NewReader(crossProtocolToolStream(strings.Contains(request.URL.Host, "anthropic")))),
			Request:    request,
		}, nil
	}
	if strings.Contains(request.URL.Host, "anthropic") {
		if request.URL.Path == "/v1/messages/count_tokens" {
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": {"application/json"}},
				Body:       io.NopCloser(strings.NewReader(`{"input_tokens":7}`)),
				Request:    request,
			}, nil
		}
		var payload struct {
			Stream bool `json:"stream"`
		}
		_ = json.Unmarshal(body, &payload)
		if request.Header.Get("Accept") == "text/event-stream" || payload.Stream {
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": {"text/event-stream"}},
				Body: io.NopCloser(strings.NewReader(
					"event: message_start\n" +
						`data: {"type":"message_start","message":{"id":"msg_stream","type":"message","role":"assistant","model":"claude-sonnet-4-6","content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":1,"output_tokens":0}}}` + "\n\n" +
						"event: content_block_start\n" +
						`data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}` + "\n\n" +
						"event: content_block_delta\n" +
						`data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"ok"}}` + "\n\n" +
						"event: content_block_stop\n" +
						`data: {"type":"content_block_stop","index":0}` + "\n\n" +
						"event: message_delta\n" +
						`data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":1}}` + "\n\n" +
						"event: message_stop\n" +
						`data: {"type":"message_stop"}` + "\n\n",
				)),
				Request: request,
			}, nil
		}
		return &http.Response{
			StatusCode: http.StatusOK,
			Header:     http.Header{"Content-Type": {"application/json"}},
			Body: io.NopCloser(strings.NewReader(
				`{"id":"msg_1","type":"message","role":"assistant","model":"claude-sonnet-4-6","content":[{"type":"text","text":"ok"}],"stop_reason":"end_turn","stop_sequence":null,"usage":{"input_tokens":1,"output_tokens":1}}`,
			)),
			Request: request,
		}, nil
	}
	if bodyError != nil {
		return &http.Response{
			StatusCode: http.StatusOK,
			Header:     http.Header{"Content-Type": {"text/event-stream"}},
			Body:       io.NopCloser(iotest.ErrReader(bodyError)),
			Request:    request,
		}, nil
	}
	return &http.Response{
		StatusCode: http.StatusOK,
		Header:     http.Header{"Content-Type": {"text/event-stream"}},
		Body: io.NopCloser(strings.NewReader(
			"data: {\"type\":\"response.completed\",\"response\":{\"id\":\"resp_1\",\"model\":\"gpt-6.1-sol\",\"status\":\"completed\",\"output\":[],\"usage\":{\"input_tokens\":1,\"output_tokens\":1,\"total_tokens\":2}}}\n\n",
		)),
		Request: request,
	}, nil
}

func (f *protocolFixtureRoundTripper) requests() []*http.Request {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]*http.Request(nil), f.seen...)
}

// HTTP field names are case insensitive; v8 deliberately emits lower-case
// Claude fingerprint keys before the network transport serializes them.
func wireHeaderValue(header http.Header, name string) string {
	for key, values := range header {
		if strings.EqualFold(key, name) {
			return strings.Join(values, ",")
		}
	}
	return ""
}
