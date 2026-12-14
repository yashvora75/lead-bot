# Lead Desk

The [GitHub Pages CRM](https://yashvora75.github.io/lead-bot/) loads live leads from the existing Google Sheet without a Google sign-in. The local lead-finding bot continues to add leads to the Sheet. The website is a static interface; the Sheet remains the database.

## Connection

The Apps Script source is in `apps-script/Code.gs`. Its web app is deployed to execute as the Sheet owner with access set to **Anyone**. The `/exec` URL is configured in `public-config.js`. The website reads all active lead tabs on opening and on Refresh. Edits to notes, follow-ups, stages, and deals are saved back to their original Sheet rows. CRM edits are recorded in the Sheet's `Activity Log` tab.

The New, Contacted, Ongoing, and Closed views are calculated from Sheet fields, so leads move between views without creating duplicate rows. Direct Sheet edits and bot writes are not included in the CRM activity log.

## Access and audit limits

Anyone with the published CRM or Apps Script URL can read the lead data and submit permitted edits. The caller selector labels changes as Yash or Priyamvada but does not verify identity. Activity records therefore cannot prove who made a change and can be altered by Sheet editors. Do not put a password, service account key, Places API key, or Sheet export in this repository.

## Cloud lead finder

Use **Run cloud finder** in the CRM, sign in to GitHub with repository write access, and choose **Run workflow** on the main branch. GitHub runs the search even if your PC is off. Refresh the CRM after the run completes.

Set these values in GitHub repository **Settings → Secrets and variables → Actions**:

- `PLACES_API_KEY` for Places API (New).
- `SHEETS_SERVICE_ACCOUNT_JSON` for a dedicated service account with Editor access to the shared lead Sheet only.
- `LEADS_SHEET_ID` for that Sheet.

The workflow adds confirmed leads with a phone or social contact to **CRM Discoveries**. Choose problems (Bad SSL, Domain Parked, Hosting Expired, Website Down), optional localities, and whether to include email-only leads. Email-only leads are saved to a **hidden** `Private Email Leads` tab that this site and the Apps Script never read (`Code.gs` also excludes it by name); only the local CRM imports it. After changing `Code.gs`, redeploy the Apps Script web app. Gmail outreach belongs to localhost. Google Places charges may apply.

## Local preview

Run `python -m http.server 8080` in this directory and open `http://localhost:8080`. The page uses the same live Sheet service as the published site.

## Automatic email (Apps Script)

`apps-script/Code.gs` can email leads in the hidden `Private Email Leads` tab (email, no phone or WhatsApp). It runs from a time trigger only, never from the public web app. Paste the file into the Apps Script project, run `sendTestToMe` once and approve the Gmail permission, check the test email, then run `enableAutoSend`. It sends up to 100 emails a day between 09:00 and 19:00 India time; anything over the limit waits for 09:00 the next day. Run `disableAutoSend` to stop. Replies and bounces are detected hourly and recorded in the tab's `Email Status` column, and the local CRM imports `sent` as contacted so it does not email them again.

The cloud finder also flags sites with no HTTPS (served over plain `http`) and sites with no mobile viewport tag (`NOT_MOBILE_FRIENDLY`). Type `auto` in the Areas box to search the built-in localities for the chosen city (27 cities are built in); any other city or country can be typed in by hand with its two-letter country code.

International runs (any country code other than `IN`) keep leads that have an email or a social link; a phone number is kept when found but is not required. Every lead with an email goes to the hidden `Private Email Leads` tab (which now has `Phone Number` and `WhatsApp` columns) and is emailed by the Apps Script sender; leads with only a social link go to `CRM Discoveries`.

Built-in international presets (type the city, put `auto` in Areas, and the country code is set for you): USA (New York, Los Angeles, Chicago, Houston, Phoenix, Philadelphia, San Antonio, San Diego, Dallas, San Jose, Austin, San Francisco, Seattle, Denver, Boston, Atlanta, Miami, Las Vegas, Washington DC), Canada (Toronto, Montreal, Vancouver, Calgary, Edmonton, Ottawa, Mississauga, Brampton, Winnipeg, Quebec City, Hamilton), Dubai (AE) and London (GB).

## Run planner

In Lead Desk, **Run cloud finder** opens a planner: pick country, city, localities, categories and problems. It shows the Google request count and a rough run time, then gives one line to paste into the `plan` box of the GitHub run form (when `plan` is filled, the other boxes are ignored). Website checks now run 8 at a time (`CHECK_WORKERS`).

**International leads are private.** Leads from outside India (anything with an email or a social link) are saved only in the hidden Private Email Leads tab and shown in the local CRM; they never appear in this public CRM.
