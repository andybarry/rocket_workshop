# Website Analytics

Open `/feedback` as a Feedback administrator and select **Website Analytics** in the orange header. The direct route is `/feedback?view=analytics`. The Feedback API independently checks the session and admin role.

Overview contains all reports on one page. **Jump to** scrolls within Overview and **Back to top** returns to the totals. Select a report in the left sidebar or the **Show** menu on narrow screens to focus on one topic. Select **Overview** to restore the dashboard. The date range stays the same across views, except for recent views and current system status. Open **Reporting notes** for gaps and reporting time changes.

**Destinations** plots daily views of each destination page. Select a name to compare one destination with the preceding period, or choose **Top 5 destinations** or **All destinations**. Moving over the chart shows counts for that date. Missing measurements leave gaps. The Geography section separately shows approximate visitor locations.

For design review, run the Feedback dev server and open [the local preview](http://localhost:5176/analytics-preview.html). This separate entry point uses deterministic sample counts. It never requests an admin report. The production build excludes the preview and sample generator.

## Exclude your own visits

In **Website Analytics → Overview → My Browser Activity**, choose **Exclude This Browser** and check for **Excluded**. Repeat for each browser profile you use to review the public site. Clearing site data removes this choice. **Resume Tracking This Browser** applies to new page loads. Neither action changes past totals, other browsers, submitted forms, Google Analytics or the counter’s existing privacy signal checks.

Feedback embeds [a preference page](../jekyll/browser-preference.html) on the public site. It accepts commands only from the matching Feedback origin and confirms the saved value. The only preference is `stageone:exclude-browser=1` in the public site's local storage. Regular visits never write this value. If verification fails, the dashboard shows **Unconfirmed**. Deploy the public site including the updated counter before the Feedback build.

**Excluded browsers** lists manual exclusions confirmed by Feedback administrators. It never lists visitors skipped because of privacy signals or blocked requests. Open Overview in each previously excluded browser to register it. Opening the dropdown or choosing **Refresh list** checks for changes. Only the browser itself can resume counting. Clearing site data can leave an old entry, so the list includes the last confirmation date in Eastern time. The sample preview uses illustrative entries only.

The admin-only `/api/website-analytics/exclusions` endpoint reads and updates a separate SQLite file next to the Feedback database (`<FEEDBACK_DB_PATH>.exclusions.sqlite`). Keep this private file writable by the Feedback service and include it in backups if the list needs to be preserved. No changes to the survey schema or Cloudflare Worker are needed. The file contains each entry number, a digest of the random Feedback reference, a broad browser and system label, and a date. The random reference stays in Feedback storage until removal is confirmed. The public counter never receives it. If the directory is unavailable, the browser preference still operates independently.

For local testing, serve Jekyll at `http://localhost:4000` and Feedback at `http://localhost:5176`. This tests the control with a separate local preference. Localhost visits are always excluded from the live counter.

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

The counter records aggregates on receipt. Events arriving after midnight can count toward the following day. Device and source categories are estimates. Country and US state are derived from Cloudflare metadata. No city or precise location is collected. Geographic groups below five views are combined in the report. Recent views use a ring of 30 one-minute counters. Browser load speed is sampled on roughly one in ten loads. Some reports shown in the sample require additional sources, including Search Console, account usage, interaction latency, layout stability and technical errors.

## Visitor estimates and Eastern reporting

The server estimates one visitor per day across the site and calculates each page separately. A visitor opening three pages counts once sitewide and once on each page. The sum for a week counts someone again on every day they return. Page repeat views equal measured views minus the sum of that page's daily viewer estimates. The once, twice, three times and four-plus groups count estimated daily viewers. All views count toward the average.

The Worker briefly combines the Cloudflare connecting address, broad device and browser categories, day and scope with a dedicated secret using HMAC-SHA-256. A few bits select a counter in a fixed array of 524,288 slots per scope. The database stores only counters. There is no saved address, full user agent, full digest, cross-page key, or browser storage. Shared school networks and slot collisions can merge visitors. Network changes can split them. These estimates cannot establish a person's identity. Unsupported or blocked views cannot be recovered. If a page or site's matched count differs from its recorded views, the affected daily estimate is unavailable. An incomplete day also suppresses estimates.

Run the new schema **before** deploying the new Worker. It is additive and safe to reapply to the existing analytics database. Keep the existing report secret and collection switch. Review the updated [privacy policy](../jekyll/privacy.html) before rollout. Check any Cloudflare account logging, tail consumers, request tracing, retention and platform backups independently of the disabled Worker observability setting. Review the covered pages, services and actual uses with the site's privacy adviser given the possibility of visitors under 13. [FTC guidance on children's privacy](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions) describes when internal analytics may qualify for an exception. Avoid user profiling, advertising uses and cross-site matching.

1. In a separate test database, verify reports and both cron triggers. Deploy the privacy notice and check exclusions before starting estimates. Deploy Feedback and the Worker using the normal release process. Preserve all unrelated settings and tokens.
2. Set a fresh, private random secret of at least 32 random bytes via `wrangler secret put VISITOR_SECRET`. Enter it only in the secret prompt. Keep it separate from the report token. Set `REPORTING_START_DAY` to a future YYYY-MM-DD **before 00:00 UTC on that date**. A blank date retains legacy UTC collection. Missing or short secrets disable estimates. Keep the first date fixed after activation, even if counting is paused. To suspend estimates alone, remove the visitor secret and keep the date. Mark affected dates incomplete on configuration changes.
3. Earlier days stay in UTC. The interval from midnight UTC to the first midnight in America/New_York appears separately in Feedback and CSV. It has only the four activity totals. Subsequent days, hours and weeks follow Eastern time including daylight saving. The overnight job at 06:17 UTC converts temporary counters to aggregate daily frequencies and discards those counters. A missed job catches up at its next run.
4. Compare one full Eastern day in Feedback and CSV. Confirm the report is admin-only. Check the two opt-out signals, blocked analytics, public forms and excluded tools. Verify the original Google tags separately. No changes to the marketing counter, its path list, or Google setup are required.

## Weekly email and storage notices

Keep `MAIL_ENABLED`, `MANUAL_MAIL_ENABLED` and `FEEDBACK_SUMMARY_ENABLED` set to `"false"` until the dedicated **workshops@stageoneeducation.com** mailbox is available and approved. A forwarding address alone cannot complete this sign-in. Do not use a personal account. Analytics, archiving and Feedback collection run independently.

1. Use the existing Google Cloud project `stageoneed` with the [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com?project=stageoneed) enabled. Stay on Google's [no-cost Standard tier](https://developers.google.com/workspace/gmail/api/guides/quotas). No DNS changes or extra hosting are needed. Check the Google Auth Platform **Audience** first. [External testing grants can expire after seven days](https://developers.google.com/identity/protocols/oauth2#expiration). Use a lasting grant for scheduled delivery. Review the impact on other clients before changing any shared consent settings.
2. In [Clients](https://console.cloud.google.com/auth/clients?project=stageoneed) use a dedicated Desktop OAuth client named **Stage One Reports**. Keep its downloaded JSON outside the repository. From `feedback`, with Node 20+ and an authenticated Wrangler CLI, run `node scripts/connect-gmail.mjs "<desktop-client.json>" "<wrangler/bin/wrangler.js>"`. Keep all three mail settings off during setup. Open the printed link on the same machine. The local listener expires after ten minutes. Use **workshops@stageoneeducation.com** and grant identity verification and Gmail sending only. The setup process checks the account and permissions before passing the offline grant to Wrangler on stdin as the Worker secret `GMAIL_OAUTH`. Keep the client file and browser callback private. To disconnect, turn off all three mail settings, revoke the reporting grant with Google and delete `GMAIL_OAUTH` from the Worker.
3. When approved, set `MANUAL_MAIL_ENABLED` to `"true"` and deploy the Worker. Check receipt of both manual reports before enabling schedules. Keep both cron triggers from the [example](analytics-worker/wrangler.example.jsonc). Set `MAIL_ENABLED` to `"true"` for the weekly email. The hourly check uses Eastern time. Monday’s 8 a.m. email covers the previous Monday through Sunday and can catch up later on Monday. Only **workshops@stageoneeducation.com** can send and receive reports and storage alerts. Existing forwarding determines where the messages arrive. Google access tokens are refreshed during delivery only. Page views and survey submissions do not contact Gmail.
4. Enable `EARLY_ARCHIVE_ENABLED` separately to activate threshold notices and capacity-based archiving. The queue stores aggregate message content until acceptance and retains the report ID. Definite rejections and token errors can retry up to eight times over 23 hours. Each attempt is claimed atomically. Ambiguous results, interrupted sends and expired items stay flagged for review under **System health**. Check the inbox and Sent mail before any manual retry. Gmail acceptance alone does not confirm inbox delivery.

The weekly email includes **System Health** using the latest dashboard readings available when the message is prepared. Traffic and coverage refer to the completed week. Storage, monthly archiving, visitor estimate settings, pending mail and any daily quota readings are a snapshot. Daily quotas reset at midnight UTC. Missing readings are labeled unavailable. Storage and usage readings older than two hours and archive checks older than 26 hours are flagged as stale. The status covers analytics operations only. The separate storage alerts still run independently.

## Admin email reports

When enabled, both **Email Report** buttons send live summaries only to **workshops@stageoneeducation.com**. Website Analytics reads the selected date range again at send time, along with current system health. Ranges up to 31 days include daily rows. Workshop Feedback reports submissions for all workshops since midnight Eastern, even when the count is zero. Dashboard filters based on the workshop date do not affect submission counts. The buttons never send individual responses or modify the schedule.

1. Apply the analytics schema including `website_test_mail`. Use a dedicated random 32-byte token encoded as 64 lowercase hex characters. Configure it via `wrangler secret put TEST_EMAIL_TOKEN` and the Feedback server's `TEST_EMAIL_TOKEN` environment variable or `testEmailToken` in the existing owner-only report configuration. Keep it separate from all other secrets. Restart Feedback after configuration.
2. Connect the reporting account as described above. The existing manual credential and cooldown table keep their original names. Manual delivery works independently of scheduled mail.
3. Sign in as an administrator. Each button has a 60-second cooldown across browsers, including after a failed delivery attempt. The Worker stores only the latest attempt time for each button. Manual reports count toward Gmail limits. Check the inbox and Sent mail before repeating an uncertain request. The scheduler never retries manual mail.

## Daily survey summary

At 8 a.m. Eastern the Worker checks the prior calendar day, including weekends. When at least one survey was submitted, **workshops@stageoneeducation.com** receives one email with the total, AI, Robotics, Mechanical Engineering and Instructor counts, and a link to [Feedback](https://input.stageoneeducation.com/feedback). Empty days are silent. Monday's weekly website email remains separate.

The authenticated `GET /api/feedback-summary` route returns yesterday's date and four counts only. The same credential protects `GET /api/feedback-summary/today` for reports sent by an administrator. Each route uses the indexed server submission timestamp in the original survey archive. Deleting or restoring a working response has no effect. It never reads answer fields or accepts a requested date. The scheduled read is independent of survey submission and public page traffic.

1. Apply the updated analytics D1 schema, including `website_feedback_check`. There is no migration for the Feedback survey database.
2. Generate a dedicated random 32-byte secret encoded as 64 lowercase hexadecimal characters. Set it as `FEEDBACK_SUMMARY_TOKEN` in the Feedback server environment and via `wrangler secret put FEEDBACK_SUMMARY_TOKEN` on the Worker. If Feedback already loads its report settings from the owner-only file, the server also accepts `summaryToken` there. Keep this secret separate from the website report token and Gmail authorization. Restart the Feedback service after configuration.
3. Verify the updated server rejects unauthenticated requests and returns the expected totals with the dedicated credential. After Gmail delivery is confirmed and `MAIL_ENABLED` is on, set `FEEDBACK_SUMMARY_ENABLED` to `"true"`. Website tracking and early archiving can remain disabled. Verify the first nonempty day against the original submissions.
4. The hourly schedule retries failed checks later that same day. A successful check marks the date even when there were no surveys. Nonempty summaries enter the shared email queue in the same transaction. Each date has a distinct send key. If the service is unavailable all day, it does not automatically email older summaries.

## Aggregate inputs

Supply one `website_days` row per measured calendar day. An absent row means unknown coverage. A row with all zeros means the counter measured no activity. Flag partial days with `incomplete=1`. The report accepts up to 1,827 days and compares them with the immediately preceding period of the same length.

- `views` counts page views, including repeats. The estimate is calculated separately.
- `clicks` counts measured interactions.
- `engaged` counts views with at least 30 seconds of initial visible time.
- `inquiries` counts accepted workshop planning requests. Contact submissions have a separate breakdown.
- `breakdowns` is JSON mapping the [supported report keys](src/analytics/report.js) to display labels and nonnegative integer counts. For example, `{"pages":{"Home":5,"AI Workshop":3},"devices":{"Desktop":6,"Mobile":2},"workshopViews":{"Artificial Intelligence":3}}`. Supply complete date breakdowns for `pages`, `workshopViews`, `locationViews` and `devices` to enable their individual trend charts. Omit unavailable groups. Use approved public page titles and fixed category labels. Combine small geographic groups before ingestion. Exclude user identifiers, IP addresses, form answers, entered text, and raw URLs.
- Optional `website_snapshot` rows can provide `recent` counts keyed by `5`, `15` and `30` minutes or `usage` estimates keyed by `requests`, `reads`, `writes` and `megabytes`. Use an ISO UTC timestamp in `as_of`. Old snapshots are ignored. The display thresholds in Dashboard.jsx are informational. No provider billing settings are modified.

## Retention and capacity

The nightly job summarizes days older than five calendar years. The original cutoff day stays available. Monthly summaries preserve views, clicks, engaged views, inquiries, recorded and incomplete days, the number of days with visitor estimates and their sum. Detailed breakdowns cannot be restored from a summary. System health and CSV show all archived months.

The hourly job reads [D1's reported database size](https://developers.cloudflare.com/d1/worker-api/return-object/). Thresholds use a [500 MB capacity](https://developers.cloudflare.com/d1/platform/limits/) with decimal MB. Upward crossings at 400 MB and 475 MB queue a warning and an urgent warning, respectively. At 450 MB, the oldest eligible month is summarized. Only completed months with finalized counters qualify. The Worker rechecks size after each month and continues one month per hourly run until usage is at most 400 MB. No minimum age applies beyond keeping the current month. It sends one 90% summary on completion or pause.

The expected totals, verification, daily deletion and checkpoint share a single D1 transaction. A failed reconciliation rolls back the month. A pending size check survives interruptions. If the size does not shrink, cannot be measured after a rollup, verification fails or no eligible month remains, further early archiving pauses. SQLite may reuse free pages without reducing reported size. Inspect System health, D1 storage and the last summary before resuming. After review, clear only the `paused` property in the singleton `website_management.state` JSON and increment its revision together. Retain all other state. The five-year job and email retries are independent of this pause.

Daily [D1 allowances](https://developers.cloudflare.com/d1/platform/pricing/) reset at midnight UTC. A successful matched view updates four rows, including two temporary counters. Other actions each update one daily row. Compaction also writes rows. Account-level request and read/write totals require separate usage data. Exhausted allowances can delay alerts, reports and counts. They do not gate the public site.

## Checks

From `feedback`, run `node --test analytics-worker/report.test.mjs scripts/feedback-summary.test.mjs` and `npm run build`. The tests use temporary SQLite databases and simulated mail delivery.

With Wrangler installed, run the following in `feedback/analytics-worker` to verify the local D1 tables and bundle. These commands do not deploy anything or confirm the database exists in the Cloudflare account.

```sh
wrangler d1 execute stageone-analytics --local --file=./schema.sql
wrangler d1 execute stageone-analytics --local --command="SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'website_%' ORDER BY name"
wrangler deploy --dry-run --outdir .wrangler/build
```
