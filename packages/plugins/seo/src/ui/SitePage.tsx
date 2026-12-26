/**
 * One site in Growth: its identity (mark, name, where its history lives, how fresh Search Console is), Crawl now,
 * and the Overview · Speed · Audit · Keywords · Growth tabs. The tab bodies are composed by the surface; the page owns only the frame.
 */
import type { PluginTranslate } from '@happier-dev/plugin-ui';
import type { ReactNode } from 'react';
import {
  Button,
  EmptyState,
  Icon,
  Menu,
  PageHeader,
  Stack,
  Tabs,
  type MenuItem,
  type PageHeaderMetaFact,
  usePluginTranslation,
} from '@happier-dev/plugin-ui';
import { useState } from 'react';
import type { SeoSiteHeader } from './model.js';
import { SiteMark } from './parts.js';

export type SeoSiteTab = 'overview' | 'speed' | 'audit' | 'keywords' | 'growth' | 'learning';

export type SeoSitePageProps = Readonly<{
  header: SeoSiteHeader;
  tab: SeoSiteTab;
  onTabChange: (tab: SeoSiteTab) => void;
  onCrawlNow: () => unknown;
  crawling: boolean;
  /** The rare site actions behind "…" (Edit site, Sync Search Console, Remove site). */
  menu: readonly MenuItem[];
  onMenuSelect?: (id: string) => void;
  overview: ReactNode;
  /** Core Web Vitals from real users, Chrome users and lab runs. */
  speed?: ReactNode;
  audit: ReactNode;
  /** The Keyword Lists attached to this site, with this site's target pages. */
  keywords?: ReactNode;
  growth: ReactNode;
  learning?: ReactNode;
}>;

function headerFacts(header: SeoSiteHeader, text: PluginTranslate): PageHeaderMetaFact[] {
  return [
    ...(header.environment
      ? [{ key: 'environment', text: header.environment }]
      : []),
    ...(header.historyPlacement === 'cloud'
      ? [{ key: 'history', text: text('plugins.seo.ui.historyOnHappierCloud', 'History on Happier Cloud') }]
      : header.historyPlacement === 'machine'
        ? [header.machineOnline
            ? { key: 'history', text: text('plugins.seo.ui.historyOn', 'History on {machine}', { machine: header.machine }) }
            : {
                key: 'history',
                text: text('plugins.seo.ui.historyOnOffline', 'History on {machine} · offline', { machine: header.machine }),
                icon: 'unavailable' as const,
              }]
        : []),
    ...(header.searchThrough
      ? [
          {
            key: 'search',
            text: text('plugins.seo.ui.searchConsoleThrough', 'Search Console through {date}', { date: header.searchThrough }),
          },
        ]
      : []),
  ];
}

export function SeoSitePage(props: SeoSitePageProps) {
  const text = usePluginTranslation();
  const [menuOpen, setMenuOpen] = useState(false);
  const { header } = props;
  return (
    <Stack gap="large" testID="seo-site-page">
      <PageHeader
        title={header.name}
        leading={<SiteMark name={header.name} />}
        meta={headerFacts(header, text)}
        actions={
          <>
            {header.machineOnline ? (
              <Button
                title={text('plugins.seo.ui.crawlNow', 'Crawl now')}
                variant="secondary"
                icon={<Icon name="refresh" size="small" />}
                busy={props.crawling}
                onPress={props.onCrawlNow}
              />
            ) : null}
            {props.menu.length > 0 ? (
              <Menu
                open={menuOpen}
                onOpenChange={setMenuOpen}
                trigger={text('plugins.seo.ui.moreSiteActions', 'More site actions')}
                triggerIcon="more"
                triggerAccessibilityLabel={text('plugins.seo.ui.moreSiteActions', 'More site actions')}
                items={props.menu}
                onSelect={(id) => {
                  setMenuOpen(false);
                  props.onMenuSelect?.(id);
                }}
              />
            ) : null}
          </>
        }
      />
      <Tabs
        value={props.tab}
        onValueChange={(value) => props.onTabChange(value as SeoSiteTab)}
        ariaLabel={header.name}
        layout="content"
      >
        <Tabs.Item value="overview" title={text('plugins.seo.ui.overview', 'Overview')}>
          {props.overview}
        </Tabs.Item>
        {props.speed !== undefined ? (
          <Tabs.Item value="speed" title={text('plugins.seo.ui.speed', 'Speed')}>
            {props.speed}
          </Tabs.Item>
        ) : null}
        <Tabs.Item value="audit" title={text('plugins.seo.ui.audit', 'Audit')}>
          {props.audit}
        </Tabs.Item>
        {props.keywords !== undefined ? (
          <Tabs.Item value="keywords" title={text('plugins.seo.ui.keywords', 'Keywords')}>
            {props.keywords}
          </Tabs.Item>
        ) : null}
        <Tabs.Item value="growth" title={text('plugins.seo.ui.growth', 'Growth')}>
          {props.growth}
        </Tabs.Item>
        {props.learning !== undefined ? (
          <Tabs.Item value="learning" title={text('plugins.seo.ui.learning', 'Learning')}>
            {props.learning}
          </Tabs.Item>
        ) : null}
      </Tabs>
    </Stack>
  );
}

/** No site yet: the first-run scene, what Growth does in one line, Add a site, and one quiet alternative. */
export function SeoFirstRun(
  props: Readonly<{ onAddSite: () => void; onConnectDeployments: () => void }>,
) {
  const text = usePluginTranslation();
  return (
    <EmptyState
      testID="seo-first-run"
      layout="page"
      scene="firstRun"
      title={text('plugins.seo.ui.seeHowSearchFindsYour', 'See how search finds your site')}
      description={text('plugins.seo.ui.happierAuditsEveryPageAfter', 'Happier audits every page after each deploy and finds the searches you are close to winning.')}
      action={
        <Button
          title={text('plugins.seo.ui.addASite', 'Add a site')}
          icon={<Icon name="add" size="small" />}
          onPress={props.onAddSite}
        />
      }
      secondaryAction={
        <Button
          title={text('plugins.seo.ui.connectDeploymentsToCrawlAfter', 'Connect Deployments to crawl after every release')}
          variant="plain"
          onPress={props.onConnectDeployments}
        />
      }
    />
  );
}
