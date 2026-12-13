"""Run a bounded discovery job and publish only shared contact fields."""
import json
import os
import re
import threading

from finder import Finder

TAB = 'CRM Discoveries'
HEADERS = ['Business Name','Profession','City','Area','Phone Number','WhatsApp',
    'Instagram Handle','Social Media Link','Website URL','Website Problem','Google Maps URL',
    'Address','Google Place ID','Call Notes','Lead Stage','Follow-up Date & Time',
    'Deal Amount','Deal Currency','Payment Status']
ISSUES = {'BAD_SSL', 'DOMAIN_PARKED'}


def identity(row):
    place = str(row.get('Google Place ID') or row.get('Place ID') or '').strip()
    business = str(row.get('Business Name','')).strip().casefold()
    website = str(row.get('Website URL','')).strip().rstrip('/').casefold()
    return ('place',place) if place else ('business',business,website)


def shared_row(record):
    if (record.get('Website Problem') not in ISSUES or not record.get('Website URL')
        or not record.get('Business Name') or not any(record.get(field) for field in HEADERS[4:8])):
        return None
    return [record.get(field,'') for field in HEADERS[:13]]


def publish(sheet, results):
    seen, target = set(), None
    for tab in sheet.worksheets():
        if tab._properties.get('hidden') or tab.title in ('Archive - Mixed Leads','Activity Log'):
            continue
        values = tab.get_all_values()
        if tab.title == TAB:
            target = tab
            if not values or values[0] != HEADERS:
                raise ValueError('Unexpected CRM Discoveries headers.')
        if values:
            seen.update(identity(dict(zip(values[0],row))) for row in values[1:])
    rows = []
    for record in results:
        row = shared_row(record)
        key = identity(record)
        if row and key not in seen:
            rows.append(row)
            seen.add(key)
    if not rows:
        return 0
    if target is None:
        target = sheet.add_worksheet(title=TAB, rows=1000, cols=len(HEADERS))
        target.update(values=[HEADERS], range_name='A1', value_input_option='RAW')
    target.append_rows(rows, value_input_option='RAW', table_range='A1:S')
    return len(rows)


def main():
    import gspread
    from google.oauth2.service_account import Credentials
    config = {'city':os.environ.get('SEARCH_CITY','').strip(),
              'region':os.environ.get('SEARCH_REGION','').strip().upper(),
              'max_results':int(os.environ.get('SEARCH_SIZE','10')), 'problems':sorted(ISSUES)}
    categories = list(dict.fromkeys(p.strip() for p in os.environ.get('SEARCH_CATEGORIES','').split(',') if p.strip()))
    if not config['city'] or len(config['city'])>120 or not re.fullmatch('[A-Z]{2}',config['region']):
        raise ValueError('Enter a city and two-letter country code.')
    if not 1 <= len(categories) <= 10 or any(len(p)>120 for p in categories) or not 1 <= config['max_results'] <= 20:
        raise ValueError('Use 1–10 categories and 1–20 results per category.')
    required = ('PLACES_API_KEY','SHEETS_SERVICE_ACCOUNT_JSON','LEADS_SHEET_ID')
    if any(not os.environ.get(key) for key in required):
        raise ValueError('Configure the three GitHub Actions repository secrets before running.')
    creds = Credentials.from_service_account_info(json.loads(os.environ['SHEETS_SERVICE_ACCOUNT_JSON']),
        scopes=['https://www.googleapis.com/auth/spreadsheets'])
    client = gspread.authorize(creds)
    client.set_timeout(25)
    sheet = client.open_by_key(os.environ['LEADS_SHEET_ID'])
    count = 0
    def reserve():
        nonlocal count
        if count >= 10:
            raise ValueError('Search request cap reached.')
        count += 1
    finder = Finder(os.environ['PLACES_API_KEY'],config,threading.Event(),reserve)
    # The cloud workflow has no use for email addresses.
    finder.bot._parse_emails = lambda _html: []
    finder.bot.extract_email = lambda _url: ''
    try:
        for category in categories:
            # Publish per category so completed work survives a later failure.
            saved = publish(sheet,list(finder.search(category,config['city'])))
            print(f'Query {count}: {saved} new shared leads saved.')
    finally:
        finder.close()


if __name__ == '__main__':
    try:
        main()
    except Exception:
        raise SystemExit('Cloud discovery stopped. Check workflow inputs, repository secrets, Places billing and Sheet access. Earlier successful writes remain saved.') from None
