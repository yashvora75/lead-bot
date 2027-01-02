"""Run a bounded discovery job.

Leads with a phone or social contact go to the shared 'CRM Discoveries' tab (public CRM).
Email-only leads go to the hidden 'Private Email Leads' tab, which the public CRM never reads
and only the local CRM imports. Email addresses are never printed in logs.
"""
import json
import os
import re
import threading
import time

from finder import Finder

TAB = 'CRM Discoveries'
PRIVATE_TAB = 'Private Email Leads'
HEADERS = ['Business Name','Profession','City','Area','Phone Number','WhatsApp',
    'Instagram Handle','Social Media Link','Website URL','Website Problem','Google Maps URL',
    'Address','Google Place ID','Call Notes','Lead Stage','Follow-up Date & Time',
    'Deal Amount','Deal Currency','Payment Status']
PRIVATE_HEADERS = ['Business Name','Profession','City','Area','Email','Phone Number','WhatsApp','Instagram Handle',
    'Social Media Link','Website URL','Website Problem','Google Maps URL','Address','Google Place ID',
    'Email Status','Sent At','Thread ID','Last Error']
CITY_AREAS = {
 "Mumbai": [
  "Andheri",
  "Bandra",
  "Borivali",
  "Dadar",
  "Powai",
  "Lower Parel",
  "Worli",
  "Malad",
  "Goregaon",
  "Kandivali",
  "Vile Parle",
  "Santacruz",
  "Chembur",
  "Ghatkopar",
  "Mulund",
  "Bhandup",
  "Kurla",
  "Colaba",
  "Fort",
  "Marine Lines",
  "Charni Road",
  "Girgaon",
  "Grant Road",
  "Byculla",
  "Matunga",
  "Sion",
  "Vikhroli",
  "Juhu",
  "Versova",
  "Malabar Hill"
 ],
 "Navi Mumbai": [
  "Vashi",
  "Nerul",
  "Belapur",
  "Kharghar",
  "Panvel",
  "Airoli",
  "Ghansoli",
  "Kopar Khairane",
  "Sanpada",
  "Turbhe",
  "Seawoods",
  "Kamothe",
  "Ulwe",
  "Juinagar",
  "Rabale"
 ],
 "Thane": [
  "Thane West",
  "Thane East",
  "Ghodbunder Road",
  "Majiwada",
  "Vartak Nagar",
  "Kopri",
  "Kolshet",
  "Wagle Estate",
  "Hiranandani Estate",
  "Naupada",
  "Charai",
  "Pokhran Road",
  "Manpada",
  "Balkum"
 ],
 "Pune": [
  "Koregaon Park",
  "Kothrud",
  "Baner",
  "Aundh",
  "Hinjewadi",
  "Wakad",
  "Viman Nagar",
  "Hadapsar",
  "Shivajinagar",
  "Camp",
  "Kalyani Nagar",
  "Boat Club Road",
  "Bund Garden",
  "Balewadi",
  "Pashan",
  "Bavdhan",
  "Erandwane",
  "Deccan Gymkhana",
  "Model Colony",
  "Kharadi",
  "Magarpatta",
  "Pimple Saudagar",
  "Sadashiv Peth",
  "Sinhagad Road",
  "NIBM Road",
  "Wanowrie",
  "Mundhwa",
  "Karve Nagar"
 ],
 "Delhi": [
  "Connaught Place",
  "Dwarka",
  "Rohini",
  "Saket",
  "Karol Bagh",
  "Lajpat Nagar",
  "Janakpuri",
  "Pitampura",
  "Vasant Kunj"
 ],
 "New Delhi": [
  "Connaught Place",
  "Chanakyapuri",
  "Karol Bagh",
  "Lajpat Nagar",
  "Saket",
  "Vasant Kunj",
  "Green Park"
 ],
 "Bengaluru": [
  "Indiranagar",
  "Koramangala",
  "Whitefield",
  "Jayanagar",
  "HSR Layout",
  "Marathahalli",
  "Electronic City",
  "MG Road"
 ],
 "Hyderabad": [
  "Banjara Hills",
  "Jubilee Hills",
  "Gachibowli",
  "Hitech City",
  "Madhapur",
  "Kukatpally",
  "Secunderabad"
 ],
 "Chennai": [
  "T Nagar",
  "Anna Nagar",
  "Adyar",
  "Velachery",
  "Nungambakkam",
  "Mylapore",
  "OMR"
 ],
 "Kolkata": [
  "Park Street",
  "Salt Lake",
  "New Town",
  "Ballygunge",
  "Howrah",
  "Gariahat",
  "Dum Dum"
 ],
 "Ahmedabad": [
  "Navrangpura",
  "Satellite",
  "Bopal",
  "Prahlad Nagar",
  "Maninagar",
  "SG Highway",
  "Vastrapur"
 ],
 "Surat": [
  "Adajan",
  "Vesu",
  "Varachha",
  "Katargam",
  "City Light",
  "Piplod"
 ],
 "Jaipur": [
  "Vaishali Nagar",
  "Malviya Nagar",
  "C Scheme",
  "Mansarovar",
  "Raja Park",
  "Tonk Road"
 ],
 "Lucknow": [
  "Gomti Nagar",
  "Hazratganj",
  "Indira Nagar",
  "Aliganj",
  "Aminabad",
  "Mahanagar",
  "Vibhuti Khand",
  "Vikas Nagar",
  "Rajajipuram",
  "Alambagh",
  "Jankipuram",
  "Kapoorthala",
  "Charbagh",
  "Sushant Golf City",
  "Faizabad Road",
  "Aashiana",
  "Telibagh",
  "Chowk"
 ],
 "Nagpur": [
  "Dharampeth",
  "Sitabuldi",
  "Sadar",
  "Manish Nagar",
  "Wardha Road",
  "Civil Lines",
  "Itwari",
  "Besa",
  "Ramdaspeth",
  "Laxmi Nagar",
  "Bajaj Nagar",
  "Trimurti Nagar",
  "Pratap Nagar",
  "Mankapur",
  "Hingna Road",
  "Somalwada"
 ],
 "Nashik": [
  "Nashik Road",
  "College Road",
  "Gangapur Road",
  "Panchavati",
  "Indira Nagar",
  "Satpur",
  "Cidco",
  "Dwarka",
  "Mumbai Naka",
  "Canada Corner",
  "Sharanpur Road",
  "Untwadi",
  "Ambad",
  "Pathardi Phata"
 ],
 "Indore": [
  "Vijay Nagar",
  "Palasia",
  "Rajwada",
  "Bhawarkuan",
  "Saket",
  "Sapna Sangeeta",
  "Rau",
  "Mahalakshmi Nagar"
 ],
 "Bhopal": [
  "MP Nagar",
  "Arera Colony",
  "New Market",
  "Kolar Road",
  "Bittan Market",
  "Hoshangabad Road",
  "Shahpura",
  "Habibganj"
 ],
 "Vadodara": [
  "Alkapuri",
  "Fatehgunj",
  "Manjalpur",
  "Gotri",
  "Karelibaug",
  "Akota",
  "Vasna Road",
  "Sayajigunj"
 ],
 "Rajkot": [
  "Kalawad Road",
  "Yagnik Road",
  "Race Course",
  "University Road",
  "Raiya Road",
  "Mavdi",
  "Gondal Road",
  "150 Feet Ring Road"
 ],
 "Gurugram": [
  "Sector 14",
  "Golf Course Road",
  "DLF Phase 1",
  "Sohna Road",
  "MG Road",
  "Udyog Vihar",
  "Sushant Lok",
  "Sector 56"
 ],
 "Noida": [
  "Sector 18",
  "Sector 62",
  "Sector 50",
  "Sector 15",
  "Sector 135",
  "Greater Noida",
  "Sector 137",
  "Sector 63",
  "Sector 16",
  "Sector 27",
  "Sector 44",
  "Sector 104",
  "Sector 75",
  "Sector 76",
  "Sector 120",
  "Sector 128"
 ],
 "Chandigarh": [
  "Sector 17",
  "Sector 22",
  "Sector 35",
  "Sector 8",
  "Sector 34",
  "Industrial Area",
  "Manimajra",
  "Sector 43"
 ],
 "Kochi": [
  "Edappally",
  "Kakkanad",
  "Marine Drive",
  "Panampilly Nagar",
  "Fort Kochi",
  "Vyttila",
  "Palarivattom",
  "Aluva"
 ],
 "Coimbatore": [
  "RS Puram",
  "Gandhipuram",
  "Peelamedu",
  "Saibaba Colony",
  "Race Course",
  "Singanallur",
  "Vadavalli",
  "Ganapathy"
 ],
 "Visakhapatnam": [
  "Dwaraka Nagar",
  "MVP Colony",
  "Gajuwaka",
  "Siripuram",
  "Madhurawada",
  "Rushikonda",
  "Seethammadhara",
  "Maharani Peta"
 ],
 "Patna": [
  "Boring Road",
  "Kankarbagh",
  "Bailey Road",
  "Patliputra",
  "Rajendra Nagar",
  "Gandhi Maidan",
  "Danapur",
  "Kurji"
 ],
 "New York": [
  "Manhattan",
  "Brooklyn",
  "Queens",
  "Bronx",
  "Staten Island",
  "Harlem",
  "Midtown",
  "Upper East Side",
  "Upper West Side",
  "Lower Manhattan",
  "Long Island City",
  "Astoria"
 ],
 "Los Angeles": [
  "Downtown LA",
  "Hollywood",
  "Santa Monica",
  "Beverly Hills",
  "Venice",
  "Pasadena",
  "Burbank",
  "Glendale",
  "Long Beach",
  "Westwood",
  "Culver City",
  "Sherman Oaks"
 ],
 "Chicago": [
  "The Loop",
  "Lincoln Park",
  "Wicker Park",
  "River North",
  "Lakeview",
  "Hyde Park",
  "Logan Square",
  "Gold Coast",
  "Evanston",
  "Oak Park"
 ],
 "Houston": [
  "Downtown",
  "Midtown",
  "Montrose",
  "The Heights",
  "Galleria",
  "Rice Village",
  "Katy",
  "Sugar Land",
  "The Woodlands",
  "Pearland"
 ],
 "Phoenix": [
  "Downtown Phoenix",
  "Scottsdale",
  "Tempe",
  "Mesa",
  "Chandler",
  "Glendale",
  "Gilbert",
  "Peoria",
  "Camelback East"
 ],
 "Philadelphia": [
  "Center City",
  "South Philadelphia",
  "Northern Liberties",
  "Fishtown",
  "University City",
  "Manayunk",
  "Old City",
  "Chestnut Hill",
  "Germantown"
 ],
 "San Antonio": [
  "Downtown",
  "Alamo Heights",
  "Stone Oak",
  "The Pearl",
  "Southtown",
  "Medical Center",
  "Westover Hills",
  "Helotes"
 ],
 "San Diego": [
  "Downtown",
  "La Jolla",
  "Pacific Beach",
  "Hillcrest",
  "North Park",
  "Mission Valley",
  "Chula Vista",
  "Carlsbad",
  "Encinitas"
 ],
 "Dallas": [
  "Downtown",
  "Uptown",
  "Deep Ellum",
  "Oak Lawn",
  "Plano",
  "Irving",
  "Frisco",
  "Richardson",
  "Addison",
  "Highland Park"
 ],
 "San Jose": [
  "Downtown",
  "Willow Glen",
  "Santana Row",
  "Almaden Valley",
  "Evergreen",
  "Cupertino",
  "Santa Clara",
  "Sunnyvale",
  "Milpitas"
 ],
 "Austin": [
  "Downtown",
  "South Congress",
  "East Austin",
  "Zilker",
  "Round Rock",
  "Cedar Park",
  "Westlake",
  "The Domain",
  "Mueller"
 ],
 "San Francisco": [
  "Financial District",
  "Mission District",
  "SoMa",
  "Marina District",
  "Nob Hill",
  "Castro",
  "Richmond District",
  "Sunset District",
  "Oakland"
 ],
 "Seattle": [
  "Downtown",
  "Capitol Hill",
  "Ballard",
  "Fremont",
  "Queen Anne",
  "Bellevue",
  "Kirkland",
  "Redmond",
  "University District"
 ],
 "Denver": [
  "LoDo",
  "Cherry Creek",
  "Capitol Hill",
  "Highlands",
  "Aurora",
  "Lakewood",
  "Littleton",
  "Boulder",
  "Arvada"
 ],
 "Boston": [
  "Back Bay",
  "Beacon Hill",
  "South End",
  "Cambridge",
  "Somerville",
  "Brookline",
  "Fenway",
  "Seaport",
  "Newton"
 ],
 "Atlanta": [
  "Midtown",
  "Buckhead",
  "Downtown",
  "Decatur",
  "Sandy Springs",
  "Marietta",
  "Alpharetta",
  "Roswell",
  "Virginia-Highland"
 ],
 "Miami": [
  "Downtown Miami",
  "Brickell",
  "Wynwood",
  "Coral Gables",
  "Miami Beach",
  "Coconut Grove",
  "Doral",
  "Aventura",
  "Fort Lauderdale"
 ],
 "Las Vegas": [
  "The Strip",
  "Downtown",
  "Summerlin",
  "Henderson",
  "North Las Vegas",
  "Spring Valley",
  "Enterprise",
  "Paradise"
 ],
 "Washington DC": [
  "Downtown DC",
  "Georgetown",
  "Dupont Circle",
  "Capitol Hill",
  "Adams Morgan",
  "Arlington",
  "Alexandria",
  "Bethesda",
  "Silver Spring"
 ],
 "Toronto": [
  "Downtown Toronto",
  "North York",
  "Scarborough",
  "Etobicoke",
  "Yorkville",
  "The Annex",
  "Leslieville",
  "Liberty Village",
  "Yonge and Eglinton",
  "East York"
 ],
 "Montreal": [
  "Downtown Montreal",
  "Plateau-Mont-Royal",
  "Old Montreal",
  "Outremont",
  "Westmount",
  "Verdun",
  "Rosemont",
  "Laval",
  "Longueuil"
 ],
 "Vancouver": [
  "Downtown Vancouver",
  "Kitsilano",
  "Gastown",
  "Yaletown",
  "Burnaby",
  "Richmond",
  "Surrey",
  "North Vancouver",
  "Mount Pleasant"
 ],
 "Calgary": [
  "Downtown Calgary",
  "Beltline",
  "Kensington",
  "Mission",
  "Bridgeland",
  "Marda Loop",
  "Airdrie",
  "Okotoks",
  "NE Calgary"
 ],
 "Edmonton": [
  "Downtown Edmonton",
  "Whyte Avenue",
  "Oliver",
  "Sherwood Park",
  "St. Albert",
  "West Edmonton",
  "Millwoods",
  "Windermere"
 ],
 "Ottawa": [
  "Downtown Ottawa",
  "Byward Market",
  "Kanata",
  "Orleans",
  "Nepean",
  "Westboro",
  "Gatineau",
  "Barrhaven",
  "Vanier"
 ],
 "Mississauga": [
  "City Centre",
  "Port Credit",
  "Streetsville",
  "Erin Mills",
  "Meadowvale",
  "Clarkson",
  "Malton",
  "Cooksville"
 ],
 "Brampton": [
  "Downtown Brampton",
  "Bramalea",
  "Springdale",
  "Heart Lake",
  "Mount Pleasant",
  "Castlemore",
  "Sandalwood"
 ],
 "Winnipeg": [
  "Downtown Winnipeg",
  "The Exchange District",
  "St. Boniface",
  "Osborne Village",
  "Transcona",
  "St. James",
  "Fort Garry"
 ],
 "Quebec City": [
  "Old Quebec",
  "Saint-Roch",
  "Limoilou",
  "Sainte-Foy",
  "Charlesbourg",
  "Beauport",
  "Levis"
 ],
 "Hamilton": [
  "Downtown Hamilton",
  "Westdale",
  "Stoney Creek",
  "Ancaster",
  "Dundas",
  "Waterdown",
  "Burlington"
 ],
 "Dubai": [
  "Deira",
  "Bur Dubai",
  "Jumeirah",
  "Business Bay",
  "Dubai Marina",
  "Downtown Dubai",
  "Al Barsha",
  "Jumeirah Lakes Towers",
  "Al Quoz",
  "Karama",
  "Satwa",
  "Mirdif",
  "Dubai Silicon Oasis",
  "International City",
  "Jebel Ali",
  "Al Nahda",
  "Dubai Sports City",
  "Motor City",
  "Arabian Ranches",
  "Dubai Hills"
 ],
 "London": [
  "Westminster",
  "Camden",
  "Islington",
  "Kensington",
  "Chelsea",
  "Shoreditch",
  "Canary Wharf",
  "Greenwich",
  "Croydon",
  "Hackney",
  "Wimbledon",
  "Brixton",
  "Stratford",
  "Ealing",
  "Richmond",
  "Harrow",
  "Bromley",
  "Clapham",
  "Hammersmith",
  "Notting Hill",
  "Soho",
  "Mayfair",
  "Holborn",
  "Lewisham",
  "Barnet"
 ],
 "Pimpri-Chinchwad": [
  "Pimple Saudagar",
  "Pimple Nilakh",
  "Wakad",
  "Akurdi",
  "Chinchwad",
  "Nigdi",
  "Thergaon",
  "Ravet",
  "Moshi",
  "Pimpri Camp",
  "Sangvi",
  "Bhosari"
 ],
 "Kalyan-Dombivli": [
  "Kalyan West",
  "Kalyan East",
  "Dombivli East",
  "Dombivli West",
  "Titwala",
  "Shilphata",
  "Badlapur"
 ],
 "Vasai-Virar": [
  "Vasai West",
  "Vasai East",
  "Virar West",
  "Virar East",
  "Nalasopara East",
  "Nalasopara West",
  "Naigaon"
 ],
 "Mira-Bhayandar": [
  "Mira Road",
  "Bhayandar West",
  "Bhayandar East",
  "Kashimira",
  "Shanti Nagar",
  "Naya Nagar"
 ],
 "Aurangabad": [
  "CIDCO",
  "Jalna Road",
  "Garkheda",
  "Osmanpura",
  "Nirala Bazar",
  "Kranti Chowk",
  "Samarth Nagar",
  "Station Road",
  "Bajaj Nagar",
  "Waluj",
  "Beed Bypass",
  "Jawahar Colony"
 ],
 "Kolhapur": [
  "Rajarampuri",
  "Tarabai Park",
  "Shahupuri",
  "Station Road",
  "Mahadwar Road",
  "Rankala",
  "Ruikar Colony",
  "Kasba Bawda",
  "Sadar Bazar"
 ],
 "Solapur": [
  "Saat Rasta",
  "Murarji Peth",
  "Hotgi Road",
  "Navi Peth",
  "Jule Solapur",
  "Vijapur Road",
  "Railway Lines",
  "Sadar Bazar"
 ],
 "Amravati": [
  "Rajapeth",
  "Camp Road",
  "Badnera Road",
  "Gadge Nagar",
  "Shegaon Naka",
  "Rukmini Nagar",
  "Jaistambh Chowk",
  "Frezarpura"
 ],
 "Nanded": [
  "Vazirabad",
  "Shivaji Nagar",
  "Taroda Naka",
  "Deglur Naka",
  "Vishnupuri",
  "Workshop Corner"
 ],
 "Sangli": [
  "Vishrambag",
  "Miraj",
  "Market Yard",
  "Kupwad",
  "Vijay Nagar",
  "Ganpati Peth"
 ],
 "Satara": [
  "Sadar Bazar",
  "Powai Naka",
  "Karanje",
  "Godoli",
  "Shahupuri",
  "Rajwada"
 ],
 "Ahmednagar": [
  "Savedi",
  "Tapovan Road",
  "Kedgaon",
  "Station Road",
  "Bhingar",
  "Sarjepura",
  "Kayani Road",
  "Nagar-Manmad Road"
 ],
 "Jalgaon": [
  "Ring Road",
  "MIDC",
  "Navi Peth",
  "Ganesh Colony",
  "Jilha Peth",
  "Pimprala",
  "Khandesh Mill Complex"
 ],
 "Akola": [
  "Ramdaspeth",
  "Tilak Road",
  "Civil Lines",
  "Gorakshan Road",
  "Murtizapur Road",
  "Jatharpeth"
 ],
 "Latur": [
  "Gandhi Chowk",
  "Ausa Road",
  "Barshi Road",
  "Nanded Road",
  "Ganj Golai",
  "Savewadi"
 ],
 "Ratnagiri": [
  "Maruti Mandir",
  "Jail Road",
  "Mandvi",
  "Nachane Road",
  "Kuvarbav",
  "MIDC"
 ],
 "Ulhasnagar": [
  "Camp 1",
  "Camp 2",
  "Camp 3",
  "Camp 4",
  "Camp 5",
  "Kalyan Road"
 ],
 "Bhiwandi": [
  "Kalher",
  "Anjurphata",
  "Kamatghar",
  "Kasar Ali",
  "Padgha",
  "Dhamankar Naka"
 ],
 "Greater Noida": [
  "Pari Chowk",
  "Alpha 1",
  "Beta 1",
  "Gamma 1",
  "Omega 1",
  "Knowledge Park",
  "Greater Noida West",
  "Jagat Farm"
 ],
 "Ghaziabad": [
  "Indirapuram",
  "Vaishali",
  "Vasundhara",
  "Raj Nagar Extension",
  "Kaushambi",
  "Crossings Republik",
  "Raj Nagar",
  "Sahibabad",
  "Nehru Nagar",
  "Kavi Nagar",
  "Siddharth Vihar",
  "Shastri Nagar",
  "Mohan Nagar"
 ],
 "Kanpur": [
  "Swaroop Nagar",
  "Civil Lines",
  "Kakadeo",
  "Arya Nagar",
  "Govind Nagar",
  "Kidwai Nagar",
  "Shyam Nagar",
  "Gumti No 5",
  "Harsh Nagar",
  "Barra",
  "Shastri Nagar",
  "Tilak Nagar"
 ],
 "Agra": [
  "Sanjay Place",
  "Sikandra",
  "Kamla Nagar",
  "Civil Lines",
  "Shahganj",
  "Dayal Bagh",
  "Taj Ganj",
  "Fatehabad Road",
  "Khandari",
  "Sadar Bazar",
  "Pratap Pura",
  "Bodla"
 ],
 "Varanasi": [
  "Sigra",
  "Lanka",
  "Bhelupur",
  "Cantonment",
  "Godowlia",
  "Maldahiya",
  "Mahmoorganj",
  "Sarnath",
  "Ravindrapuri",
  "Lahurabir"
 ],
 "Prayagraj": [
  "Civil Lines",
  "Lukerganj",
  "Allenganj",
  "Katra",
  "Jhunsi",
  "Naini",
  "Tagore Town",
  "George Town",
  "Chowk",
  "Colonelganj"
 ],
 "Meerut": [
  "Begum Bridge",
  "Abu Lane",
  "Shastri Nagar",
  "Sadar Bazar",
  "Modipuram",
  "Garh Road",
  "Pallavpuram",
  "Delhi Road",
  "Ganga Nagar",
  "Jagriti Vihar"
 ],
 "Bareilly": [
  "Civil Lines",
  "Rampur Garden",
  "Pilibhit Bypass",
  "Izzatnagar",
  "Subhash Nagar",
  "Rajendra Nagar",
  "Bithri Chainpur"
 ],
 "Aligarh": [
  "Civil Lines",
  "Ramghat Road",
  "Sasni Gate",
  "Marris Road",
  "Dodhpur",
  "Sarai Rahman",
  "Medical Road"
 ],
 "Moradabad": [
  "Civil Lines",
  "Kanth Road",
  "Ramganga Vihar",
  "Delhi Road",
  "Lajpat Nagar",
  "Budh Bazar"
 ],
 "Gorakhpur": [
  "Gorakhnath",
  "Golghar",
  "Medical College Road",
  "Rustampur",
  "Betiahata",
  "Taramandal",
  "Civil Lines",
  "Asuran Chowk"
 ],
 "Mathura": [
  "Krishna Nagar",
  "Vrindavan",
  "Civil Lines",
  "Holi Gate",
  "Bhuteshwar",
  "Masani"
 ],
 "Jhansi": [
  "Civil Lines",
  "Sipri Bazar",
  "Elite Chauraha",
  "Sipri",
  "Gwalior Road",
  "Medical College Road"
 ],
 "Saharanpur": [
  "Court Road",
  "Civil Lines",
  "Ambala Road",
  "Delhi Road",
  "Hakikat Nagar"
 ],
 "Muzaffarnagar": [
  "Civil Lines",
  "Kachehri Road",
  "New Mandi",
  "Khalapar",
  "Bhopa Road",
  "Shamli Road"
 ],
 "Firozabad": [
  "Civil Lines",
  "Agra Road",
  "Tundla Road",
  "Nagla Sehjana",
  "Sirsaganj Road",
  "Kotla Road"
 ]
}
# Country code for cities that are outside India.
CITY_REGION = {"New York": "US", "Los Angeles": "US", "Chicago": "US", "Houston": "US", "Phoenix": "US", "Philadelphia": "US", "San Antonio": "US", "San Diego": "US", "Dallas": "US", "San Jose": "US", "Austin": "US", "San Francisco": "US", "Seattle": "US", "Denver": "US", "Boston": "US", "Atlanta": "US", "Miami": "US", "Las Vegas": "US", "Washington DC": "US", "Toronto": "CA", "Montreal": "CA", "Vancouver": "CA", "Calgary": "CA", "Edmonton": "CA", "Ottawa": "CA", "Mississauga": "CA", "Brampton": "CA", "Winnipeg": "CA", "Quebec City": "CA", "Hamilton": "CA", "Dubai": "AE", "London": "GB"}

ALLOWED_PROBLEMS = {'BAD_SSL', 'DOMAIN_PARKED', 'HOSTING_EXPIRED', 'WEBSITE_DOWN', 'NO_HTTPS', 'NOT_MOBILE_FRIENDLY', 'NO_WEBSITE', 'SOCIAL_MEDIA_AS_WEBSITE'}
CONTACT_FIELDS = ('Phone Number', 'WhatsApp', 'Instagram Handle', 'Social Media Link')
MAX_SEARCHES = 5000
FREE_MONTHLY_LIMIT = int(os.environ.get('FREE_MONTHLY_LIMIT', '7000'))  # Enterprise-tier free calls on Google's India pricing


def identity(row):
    """All the ways a lead can be recognised. Older tabs have no Place ID, so also match on
    name + website and on name + phone, otherwise the same business is saved twice."""
    place = str(row.get('Google Place ID') or row.get('Place ID') or '').strip()
    business = str(row.get('Business Name','')).strip().casefold()
    website = re.sub(r'^https?://(www\.)?', '', str(row.get('Website URL','')).strip().casefold()).rstrip('/')
    phone = re.sub(r'\D', '', str(row.get('Phone Number','')))[-10:]
    keys = set()
    if place:
        keys.add(('place', place))
    if business and website:
        keys.add(('business', business, website))
    if business and len(phone) >= 8:
        keys.add(('phone', business, phone))
    return keys or {('business', business, website)}


def shared_row(record, problems, international=False):
    # International leads are for email/social outreach: a phone number alone is not enough.
    # International leads never go to the public CRM; they are kept private (see private_row).
    if international:
        return None
    fields = CONTACT_FIELDS
    if (record.get('Website Problem') not in problems or (not record.get('Website URL') and record.get('Website Problem') != 'NO_WEBSITE')
        or not record.get('Business Name') or not any(record.get(field) for field in fields)):
        return None
    return [record.get(field,'') for field in HEADERS[:13]]


def private_row(record, problems, international=False):
    # India: email plus optional social links, but no phone or WhatsApp, stays out of the public CRM.
    # International: any lead with an email OR a social link goes here (never to the public CRM); phone is a bonus.
    has_contact = record.get('Email') or (international and (record.get('Instagram Handle') or record.get('Social Media Link')))
    if (record.get('Website Problem') not in problems or (not record.get('Website URL') and record.get('Website Problem') != 'NO_WEBSITE')
        or not record.get('Business Name') or not has_contact
        or (not international and (record.get('Phone Number') or record.get('WhatsApp')))):
        return None
    return [record.get(field,'') for field in PRIVATE_HEADERS]


def ensure_private_tab(sheet, tab):
    if tab is None:
        tab = sheet.add_worksheet(title=PRIVATE_TAB, rows=1000, cols=len(PRIVATE_HEADERS))
        tab.update(values=[PRIVATE_HEADERS], range_name='A1', value_input_option='RAW')
    if not tab._properties.get('hidden'):
        tab.hide()
    return tab


_CACHE = {}


def with_retry(call, *args, **kwargs):
    """Google Sheets allows about 60 reads a minute; wait and retry when it says slow down."""
    import gspread
    for attempt in range(7):
        try:
            return call(*args, **kwargs)
        except gspread.exceptions.APIError as error:
            code = getattr(getattr(error, 'response', None), 'status_code', 0)
            if code not in (429, 500, 502, 503, 504) or attempt == 6:
                raise
            wait = 20 * (attempt + 1)
            print(f'Google Sheets said slow down (HTTP {code}); waiting {wait}s and retrying.', flush=True)
            time.sleep(wait)


def load_sheet_state(sheet):
    """Read every tab once per run; later searches reuse the saved list instead of re-reading the whole Sheet."""
    seen, target, private = set(), None, None
    for tab in with_retry(sheet.worksheets):
        if tab.title == PRIVATE_TAB:
            private = tab
        elif tab._properties.get('hidden') or tab.title in ('Archive - Mixed Leads','Activity Log'):
            continue
        values = with_retry(tab.get_all_values)
        if tab.title == TAB:
            target = tab
            # The CRM adds its own columns (Call Notes, Lead Stage, ...) after the finder's columns; only the first ones must match.
            if not values or values[0][:len(HEADERS)] != HEADERS:
                raise ValueError('Unexpected CRM Discoveries headers.')
        if tab.title == PRIVATE_TAB and values and values[0][:len(PRIVATE_HEADERS)] != PRIVATE_HEADERS:
            raise ValueError('Unexpected Private Email Leads headers.')
        if values:
            for row in values[1:]:
                seen.update(identity(dict(zip(values[0],row))))
    _CACHE.update(seen=seen, target=target, private=private)


def publish(sheet, results, problems, include_email_only, international=False):
    if 'seen' not in _CACHE:
        load_sheet_state(sheet)
    seen, target, private = _CACHE['seen'], _CACHE['target'], _CACHE['private']
    shared, hidden = [], []
    for record in results:
        keys = identity(record)
        if keys & seen:
            continue
        if include_email_only:
            row = private_row(record, problems, international)
            if row:
                hidden.append(row)
                seen.update(keys)
                continue
        row = shared_row(record, problems, international)
        if row:
            shared.append(row)
            seen.update(keys)
    if shared:
        if target is None:
            target = with_retry(sheet.add_worksheet, title=TAB, rows=1000, cols=len(HEADERS))
            with_retry(target.update, values=[HEADERS], range_name='A1', value_input_option='RAW')
            _CACHE['target'] = target
        with_retry(target.append_rows, shared, value_input_option='RAW', table_range='A1:S')
    if hidden:
        private = ensure_private_tab(sheet, private)
        _CACHE['private'] = private
        with_retry(private.append_rows, hidden, value_input_option='RAW', table_range='A1:R')
    return len(shared), len(hidden)


CATEGORY_FLAGS = {'CAT_RESTAURANTS': 'restaurants', 'CAT_DENTISTS': 'dentists', 'CAT_CLINICS': 'clinics',
    'CAT_HOSPITALS': 'hospitals', 'CAT_LAW_FIRMS': 'law firms', 'CAT_REAL_ESTATE_BROKERS': 'real estate brokers',
    'CAT_SALONS': 'salons', 'CAT_GYMS': 'gyms', 'CAT_CAFES': 'cafes', 'CAT_INTERIOR_DESIGNERS': 'interior designers'}
PROBLEM_FLAGS = {'PROB_BAD_SSL': 'BAD_SSL', 'PROB_DOMAIN_PARKED': 'DOMAIN_PARKED',
    'PROB_HOSTING_EXPIRED': 'HOSTING_EXPIRED', 'PROB_WEBSITE_DOWN': 'WEBSITE_DOWN',
    'PROB_NO_HTTPS': 'NO_HTTPS', 'PROB_NOT_MOBILE_FRIENDLY': 'NOT_MOBILE_FRIENDLY'}


def ticked(flags):
    return [value for key, value in flags.items() if os.environ.get(key, '').strip().lower() == 'true']


class MonthlyLimitReached(Exception):
    pass


def google_month_used(info):
    """Places requests this month from Cloud Monitoring, or None if it cannot be read."""
    import requests
    from datetime import datetime, timezone
    from google.auth.transport.requests import Request
    from google.oauth2.service_account import Credentials
    best = None
    try:
        creds = Credentials.from_service_account_info(info, scopes=['https://www.googleapis.com/auth/cloud-platform'])
        creds.refresh(Request())
        now = datetime.now(timezone.utc)
        start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        for metric in ('metric.type="maps.googleapis.com/service/v2/request_count" AND resource.type="maps.googleapis.com/Api" AND resource.label."service"="places.googleapis.com"',
                       'metric.type="serviceruntime.googleapis.com/api/request_count" AND resource.type="consumed_api" AND resource.label."service"="places.googleapis.com"'):
            res = requests.get(f"https://monitoring.googleapis.com/v3/projects/{info['project_id']}/timeSeries",
                headers={'Authorization': 'Bearer ' + creds.token}, timeout=15,
                params={'filter': metric, 'interval.startTime': start.isoformat().replace('+00:00', 'Z'),
                        'interval.endTime': now.isoformat().replace('+00:00', 'Z'), 'aggregation.alignmentPeriod': '86400s',
                        'aggregation.perSeriesAligner': 'ALIGN_DELTA', 'aggregation.crossSeriesReducer': 'REDUCE_SUM'})
            if res.status_code == 200:
                total = sum(int(float(v.get('int64Value', v.get('doubleValue', 0)) or 0))
                            for item in res.json().get('timeSeries', []) for point in item.get('points', []) for v in [point.get('value', {})])
                # Google's two metrics update at different speeds; the higher one is the safer count.
                best = total if best is None else max(best, total)
        return best
    except Exception:
        return None


def split_list(name, default=''):
    return list(dict.fromkeys(p.strip() for p in os.environ.get(name, default).split(',') if p.strip()))


def main():
    import gspread
    from google.oauth2.service_account import Credentials
    problems = set(ticked(PROBLEM_FLAGS))
    include_email_only = os.environ.get('INCLUDE_EMAIL_ONLY', 'false').strip().lower() == 'true'
    pages = int(os.environ.get('SEARCH_PAGES', '1'))
    config = {'city':os.environ.get('SEARCH_CITY','').strip(),
              'region':os.environ.get('SEARCH_REGION','').strip().upper(),
              'max_results':int(os.environ.get('SEARCH_SIZE','20')), 'pages':pages, 'problems':sorted(problems)}
    categories = list(dict.fromkeys(ticked(CATEGORY_FLAGS) + split_list('SEARCH_CATEGORIES')))
    areas_setting = os.environ.get('SEARCH_AREAS', '').strip()
    areas = split_list('SEARCH_AREAS') or [config['city']]
    plan_text = os.environ.get('SEARCH_PLAN', '').strip()
    if plan_text:
        # A plan pasted from the Lead Desk Run planner replaces the individual form fields.
        try:
            plan = json.loads(plan_text)
        except ValueError:
            plan = None
        if not isinstance(plan, dict):
            raise ValueError('The plan is not valid. Copy it again from the Run planner.')
        config['city'] = str(plan.get('city', '')).strip()
        config['region'] = str(plan.get('region', '')).strip().upper()
        config['pages'] = pages = int(plan.get('pages', 3))
        config['max_results'] = int(plan.get('size', 20))
        problems = set(str(p) for p in (plan.get('problems') or []))
        config['problems'] = sorted(problems)
        categories = list(dict.fromkeys(str(c).strip() for c in (plan.get('categories') or []) if str(c).strip()))
        include_email_only = bool(plan.get('email_only', include_email_only))
        raw_areas = plan.get('areas') or []
        areas_setting = 'auto' if raw_areas == 'auto' else ''
        areas = [config['city']] if raw_areas == 'auto' or not raw_areas else [str(a).strip() for a in raw_areas if str(a).strip()]
    if areas_setting.lower() == 'auto':
        areas = CITY_AREAS.get(config['city'].title(), CITY_AREAS.get(config['city'])) or [config['city']]
        known = CITY_REGION.get(config['city'].title(), CITY_REGION.get(config['city']))
        if known and known != config['region']:
            print(f"Using country code {known} for {config['city']} (you typed {config['region']}).")
            config['region'] = known
    if plan_text:
        print(f"Using the Run planner plan: {config['city']} ({config['region']}), {len(categories)} categories, "
              f"{len(areas)} areas, {pages} pages.")
    international = config['region'] != 'IN'
    if international:
        include_email_only = True  # International outreach is by email and social, so always look for email.
        print('International run: keeping leads with an email or a social link; phone numbers are kept when found.')

    if not config['city'] or len(config['city'])>120 or not re.fullmatch('[A-Z]{2}',config['region']):
        raise ValueError('Enter a city and two-letter country code.')
    if not 1 <= len(categories) <= 15 or any(len(p)>120 for p in categories) or not 1 <= config['max_results'] <= 20 or not 1 <= pages <= 3:
        raise ValueError('Use 1–15 categories, 1–20 places per page and 1–3 pages.')
    if not problems or not problems <= ALLOWED_PROBLEMS:
        raise ValueError('Tick at least one website problem.')
    if len(areas) > 30 or any(len(a)>120 for a in areas) or len(categories)*len(areas)*pages > MAX_SEARCHES:
        raise ValueError(f'Use up to 30 areas; categories x areas x pages must be {MAX_SEARCHES} or fewer.')
    required = ('PLACES_API_KEY','SHEETS_SERVICE_ACCOUNT_JSON','LEADS_SHEET_ID')
    if any(not os.environ.get(key) for key in required):
        raise ValueError('Configure the three GitHub Actions repository secrets before running.')
    info = json.loads(os.environ['SHEETS_SERVICE_ACCOUNT_JSON'])
    creds = Credentials.from_service_account_info(info, scopes=['https://www.googleapis.com/auth/spreadsheets'])
    client = gspread.authorize(creds)
    client.set_timeout(25)
    sheet = client.open_by_key(os.environ['LEADS_SHEET_ID'])
    baseline = google_month_used(info)
    if baseline is None:
        raise ValueError('Could not read this month\'s Google usage, so the run was not started.')
    print(f'Google Places used this month before this run: {baseline} of {FREE_MONTHLY_LIMIT} free.')
    state = {'count': 0, 'baseline': baseline, 'live': baseline}
    def reserve():
        if state['count'] >= MAX_SEARCHES:
            raise ValueError('Search request cap reached.')
        if state['count'] and state['count'] % 50 == 0:
            live = google_month_used(info)
            if live is not None:
                state['live'] = live
        used = max(state['live'], state['baseline'] + state['count'])
        if used >= FREE_MONTHLY_LIMIT:
            raise MonthlyLimitReached()
        state['count'] += 1
    finder = Finder(os.environ['PLACES_API_KEY'],config,threading.Event(),reserve)
    if not include_email_only:
        # Email discovery only runs when private email-only leads are requested.
        finder.bot._parse_emails = lambda _html: []
        finder.bot.extract_email = lambda _url: ''
    saved_shared = saved_private = 0
    started = time.time()
    try:
        for category in categories:
            for area in areas:
                batch = []
                try:
                    for record in finder.search(category, area):
                        batch.append(record)
                except MonthlyLimitReached:
                    shared, hidden = publish(sheet, batch, problems, include_email_only, international)
                    saved_shared += shared; saved_private += hidden
                    print(f'Google monthly free limit of {FREE_MONTHLY_LIMIT} reached. Stopped midway after {state["count"]} requests; '
                          f'{saved_shared} shared and {saved_private} private email leads saved this run.')
                    return
                # Publish per search so completed work survives a later failure.
                shared, hidden = publish(sheet, batch, problems, include_email_only, international)
                saved_shared += shared; saved_private += hidden
                print(f'Search {state["count"]} ({category} / {area}): {shared} shared leads, {hidden} private email leads saved. '
                      f'[{(time.time() - started) / 60:.0f} min elapsed]')
        print(f'Finished {state["count"]} requests: {saved_shared} shared and {saved_private} private email leads saved.')
    finally:
        finder.close()


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        # Show what actually failed (never the secrets themselves) so a failed run is easy to diagnose.
        print(f'Error: {type(error).__name__}: {str(error)[:400]}', flush=True)
        raise SystemExit('Cloud discovery stopped. Check workflow inputs, repository secrets, Places billing and Sheet access. Earlier successful writes remain saved.') from None
