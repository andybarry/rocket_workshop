# Website Analytics

Open `/feedback` as a Feedback administrator and select **Website Analytics** in the orange header. The direct route is `/feedback?view=analytics`. The Feedback API independently checks the session and admin role.

For design review, run the Feedback dev server and open [the local preview](http://localhost:5176/analytics-preview.html). This separate entry point uses deterministic sample counts. It never requests an admin report. The production build excludes the preview and sample generator.

On the configured Windows workstation, run `./analytics-worker/start-local.ps1` in PowerShell from the Feedback folder before starting Vite with `npm run dev`. The launcher binds the API to loopback, checks the Worker origin and uses the Windows user's encrypted reporting credential under `%LOCALAPPDATA%\StageOneEducation\WebsiteAnalytics`. The deployed Feedback server needs its own environment configuration. Keep credentials outside the project.

## Data flow

The reporting endpoint is read-only. It makes no calls to Google and has no access to historical Google data. Collection requires both the Jekyll switch and the Worker switch. Keep interactive workshop tools, portals, survey forms and admin pages out of the public measurement scope.

1. In `feedback/analytics-worker`, use [wrangler.example.jsonc](analytics-worker/wrangler.example.jsonc) as the template for the ignored `wrangler.jsonc`. Set the name and ID of the dedicated analytics D1 database. Confirm the ID and account before applying [schema.sql](analytics-worker/schema.sql) remotely. Keep survey data separate.
2. The configuration binds the database as `DB` on the [report Worker](analytics-worker/worker.js). Set `REPORT_TOKEN` as a Worker secret. Only authenticated requests can read `GET /report?from=YYYY-MM-DD&to=YYYY-MM-DD`.
3. Set `WEBSITE_ANALYTICS_URL` to the Worker's HTTPS origin and `WEBSITE_ANALYTICS_TOKEN` to the matching secret in the Feedback server environment. Never use a Vite variable for either credential. Restart the Feedback API after changing its environment.
4. If both variables are absent, the production server reads the owner-only file `~/.config/stageone-feedback/reports.json` (mode 0600). It contains the approved HTTPS origin in `endpoint` and the 64-character hex secret in `token`. Restart Feedback after a change. Without either configuration the dashboard shows a connection notice.

## Counter activation

The public website is served independently from the counter. The Worker receives optional background requests after page load and does not proxy website traffic.

1. For a local Worker simulation, apply the schema to a local D1 database, then use Wrangler dev with a local test token and the Worker variable `COLLECTION_ENABLED` set to the string `true`. Use synthetic events only. The public hostname restriction intentionally excludes localhost.
2. The only eligible paths are in [analytics_pages.json](../jekyll/_data/analytics_pages.json). The Jekyll configuration enables the loader with `website_analytics_enabled: true`. The [script](../jekyll/js/site-usage.js) checks both the public hostname and exact page path. It skips visitors using GPC or Do Not Track. It does not write browser storage or transmit raw link URLs, referrers, form contents or credentials.
3. Before enabling collection, confirm the privacy notice is current, check capacity, and review rate limiting for the public endpoint. Origin checks exclude ordinary cross-site calls but cannot prove a visitor is human. If approved, deploy the updated Worker with the collection switch enabled. Deploy the enabled public build separately. Only the report API needs the server token. Never expose it to the website.
4. Verify an anonymous report is denied, a controlled public page view increments the expected day, and an excluded tool does not. Disable the Worker variable to stop writes and rebuild the site without the Jekyll flag to stop requests. Feedback and the public site continue independently.

The counter records event totals in UTC. Events arriving after midnight can count toward the following day. Device and source categories are estimates. Country and US state are derived from Cloudflare metadata. No city or precise location is collected. Geographic groups below five views are combined in the report. Recent views use a ring of 30 one-minute counters. Browser load speed is sampled on roughly one in ten loads. Some reports shown in the sample require additional sources, including Search Console, account usage, interaction latency, layout stability and technical errors.

## Aggregate inputs

Supply one `website_days` row per measured UTC day. An absent row means unknown coverage. A row with all zeros means the counter measured no activity. Flag partial days with `incomplete=1`. The report accepts up to 1,827 days and compares them with the immediately preceding period of the same length.

- `views` counts page views, including repeats. There is no unique visitor estimate.
- `clicks` counts measured interactions.
- `engaged` counts views with at least 30 seconds of initial visible time.
- `inquiries` counts accepted workshop planning requests. Contact submissions have a separate breakdown.
- `breakdowns` is JSON mapping the [supported report keys](src/analytics/report.js) to display labels and nonnegative integer counts. For example, `{"pages":{"Home":5,"AI Workshop":3},"devices":{"Desktop":6,"Mobile":2},"workshopViews":{"Artificial Intelligence":3}}`. Supply complete date breakdowns for `pages`, `workshopViews`, `locationViews` and `devices` to enable their individual trend charts. Omit unavailable groups. Use approved public page titles and fixed category labels. Combine small geographic groups before ingestion. Exclude user identifiers, IP addresses, form answers, entered text, and raw URLs.
- Optional `website_snapshot` rows can provide `recent` counts keyed by `5`, `15` and `30` minutes or `usage` estimates keyed by `requests`, `reads`, `writes` and `megabytes`. Use an ISO UTC timestamp in `as_of`. Old snapshots are ignored. The display thresholds in Dashboard.jsx are informational. No provider billing settings are modified.

## Five-year archive

The Worker runs [archiveDays](analytics-worker/archive.js) every day at 02:17 UTC. Keep the cron trigger in the Worker configuration. The job combines days older than five calendar years into monthly totals for views, clicks, engaged views, inquiries, measured days and incomplete days. The cutoff day remains available. Monthly summaries omit detailed breakdowns. The archive, daily row removal and success timestamp commit in one transaction. A failure leaves the data available for the next run. Check the last successful run and all archived months in **System health** or export the monthly totals in the CSV. The date filter applies to daily reports only.

## Checks

From `feedback`, run `node --test analytics-worker/report.test.mjs` and `npm run build`. The tests use temporary in-memory SQL tables and do not modify surveys.

With Wrangler installed, run the following in `feedback/analytics-worker` to verify the local D1 tables and bundle. These commands do not deploy anything or confirm the database exists in the Cloudflare account.

```sh
wrangler d1 execute stageone-analytics --local --file=./schema.sql
wrangler d1 execute stageone-analytics --local --command="SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'website_%' ORDER BY name"
wrangler deploy --dry-run --outdir .wrangler/build
```
