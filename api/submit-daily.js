// functions-src/submit-daily.ts
import { createClient } from "@supabase/supabase-js";

// src/Cities_v2.json
var Cities_v2_default = [
  {
    name: "new-york",
    displayName: "New York",
    difficulty: "easy",
    mode: "us",
    points: [
      {
        label: "Battery Park, Lower Manhattan",
        lat: 40.7026,
        lng: -74.0164
      },
      {
        label: "Central Park",
        lat: 40.7829,
        lng: -73.9654
      },
      {
        label: "Empire State Building",
        lat: 40.7484,
        lng: -73.9857
      }
    ]
  },
  {
    name: "chicago",
    displayName: "Chicago",
    difficulty: "easy",
    mode: "us",
    points: [
      {
        label: "Millennium Park",
        lat: 41.8827,
        lng: -87.6233
      },
      {
        label: "Hyde Park / University of Chicago",
        lat: 41.7943,
        lng: -87.5907
      },
      {
        label: "Wrigley Field",
        lat: 41.9484,
        lng: -87.6553
      }
    ]
  },
  {
    name: "los-angeles",
    displayName: "Los Angeles",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Crypto.com Arena / LA Live",
        lat: 34.043,
        lng: -118.2673
      },
      {
        label: "Griffith Observatory",
        lat: 34.1184,
        lng: -118.3004
      },
      {
        label: "Dodger Stadium",
        lat: 34.0739,
        lng: -118.24
      }
    ]
  },
  {
    name: "san-francisco",
    displayName: "San Francisco",
    difficulty: "easy",
    mode: "us",
    points: [
      {
        label: "Embarcadero / Financial District",
        lat: 37.7951,
        lng: -122.3965
      },
      {
        label: "Golden Gate Bridge",
        lat: 37.8199,
        lng: -122.4783
      },
      {
        label: "Golden Gate Park / de Young Museum",
        lat: 37.7694,
        lng: -122.4862
      }
    ]
  },
  {
    name: "denver",
    displayName: "Denver",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Civic Center Park",
        lat: 39.7392,
        lng: -104.9903
      },
      {
        label: "Denver City Park",
        lat: 39.7477,
        lng: -104.949
      },
      {
        label: "University of Denver",
        lat: 39.6766,
        lng: -104.9619
      }
    ]
  },
  {
    name: "miami",
    displayName: "Miami",
    difficulty: "easy",
    mode: "us",
    points: [
      {
        label: "Bayfront Park",
        lat: 25.775,
        lng: -80.1866
      },
      {
        label: "South Beach / Ocean Drive",
        lat: 25.7907,
        lng: -80.13
      },
      {
        label: "Vizcaya Museum & Gardens",
        lat: 25.7443,
        lng: -80.2106
      }
    ]
  },
  {
    name: "seattle",
    displayName: "Seattle",
    difficulty: "easy",
    mode: "us",
    points: [
      {
        label: "Downtown Seattle",
        lat: 47.6062,
        lng: -122.3321
      },
      {
        label: "University of Washington",
        lat: 47.6553,
        lng: -122.3035
      },
      {
        label: "Alki Point",
        lat: 47.5809,
        lng: -122.4076
      }
    ]
  },
  {
    name: "boston",
    displayName: "Boston",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Downtown Boston / Government Center",
        lat: 42.3601,
        lng: -71.0589
      },
      {
        label: "Fenway Park",
        lat: 42.3467,
        lng: -71.0972
      },
      {
        label: "Harvard University",
        lat: 42.377,
        lng: -71.1167
      }
    ]
  },
  {
    name: "austin",
    displayName: "Austin",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Downtown Austin",
        lat: 30.2672,
        lng: -97.7431
      },
      {
        label: "Mueller (former airport redevelopment)",
        lat: 30.2989,
        lng: -97.7057
      },
      {
        label: "Barton Creek Greenbelt",
        lat: 30.245,
        lng: -97.81
      }
    ]
  },
  {
    name: "phoenix",
    displayName: "Phoenix",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Downtown Phoenix",
        lat: 33.4484,
        lng: -112.074
      },
      {
        label: "Camelback Mountain",
        lat: 33.5183,
        lng: -111.9647
      },
      {
        label: "Papago Park",
        lat: 33.4569,
        lng: -111.9459
      }
    ]
  },
  {
    name: "washington-dc",
    displayName: "Washington, DC",
    difficulty: "easy",
    mode: "us",
    points: [
      {
        label: "The National Mall",
        lat: 38.8893,
        lng: -77.0254
      },
      {
        label: "Washington National Cathedral",
        lat: 38.9313,
        lng: -77.0706
      },
      {
        label: "RFK Stadium / Anacostia",
        lat: 38.8898,
        lng: -76.9683
      }
    ]
  },
  {
    name: "philadelphia",
    displayName: "Philadelphia",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Independence Hall",
        lat: 39.9496,
        lng: -75.1503
      },
      {
        label: "Philadelphia Zoo",
        lat: 39.9736,
        lng: -75.1911
      },
      {
        label: "South Philly Sports Complex",
        lat: 39.9061,
        lng: -75.1665
      }
    ]
  },
  {
    name: "houston",
    displayName: "Houston",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Downtown Houston",
        lat: 29.7563,
        lng: -95.3568
      },
      {
        label: "Hermann Park / Houston Zoo",
        lat: 29.7174,
        lng: -95.3903
      },
      {
        label: "Uptown Houston / The Galleria",
        lat: 29.7396,
        lng: -95.4613
      }
    ]
  },
  {
    name: "dallas",
    displayName: "Dallas",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Downtown Dallas",
        lat: 32.7894,
        lng: -96.8028
      },
      {
        label: "Dallas Arboretum",
        lat: 32.8218,
        lng: -96.7422
      },
      {
        label: "Bishop Arts District",
        lat: 32.7488,
        lng: -96.8281
      }
    ]
  },
  {
    name: "san-antonio",
    displayName: "San Antonio",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "The Alamo",
        lat: 29.426,
        lng: -98.4861
      },
      {
        label: "Brackenridge Park / Zoo",
        lat: 29.4614,
        lng: -98.4736
      },
      {
        label: "Fort Sam Houston",
        lat: 29.4658,
        lng: -98.4331
      }
    ]
  },
  {
    name: "san-diego",
    displayName: "San Diego",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Gaslamp Quarter",
        lat: 32.7341,
        lng: -117.1449
      },
      {
        label: "Coronado / Hotel del Coronado",
        lat: 32.6859,
        lng: -117.1831
      },
      {
        label: "SeaWorld / Mission Bay",
        lat: 32.7643,
        lng: -117.2262
      }
    ]
  },
  {
    name: "portland",
    displayName: "Portland, OR",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Pioneer Courthouse Square",
        lat: 45.5189,
        lng: -122.6713
      },
      {
        label: "Reed College",
        lat: 45.4823,
        lng: -122.6339
      },
      {
        label: "Mt. Tabor Park",
        lat: 45.5118,
        lng: -122.5972
      }
    ]
  },
  {
    name: "minneapolis",
    displayName: "Minneapolis",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Downtown Minneapolis",
        lat: 44.9778,
        lng: -93.265
      },
      {
        label: "Lake Bde Maka Ska",
        lat: 44.9483,
        lng: -93.3066
      },
      {
        label: "Columbia Heights / Northeast Minneapolis",
        lat: 45.005,
        lng: -93.25
      }
    ]
  },
  {
    name: "detroit",
    displayName: "Detroit",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Campus Martius Park",
        lat: 42.3315,
        lng: -83.0467
      },
      {
        label: "Belle Isle Park",
        lat: 42.3398,
        lng: -82.9857
      },
      {
        label: "Midtown Detroit / Wayne State University",
        lat: 42.3576,
        lng: -83.0666
      }
    ]
  },
  {
    name: "atlanta",
    displayName: "Atlanta",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Centennial Olympic Park",
        lat: 33.7603,
        lng: -84.3935
      },
      {
        label: "Piedmont Park",
        lat: 33.7879,
        lng: -84.3733
      },
      {
        label: "Hartsfield-Jackson Airport",
        lat: 33.6407,
        lng: -84.4277
      }
    ]
  },
  {
    name: "new-orleans",
    displayName: "New Orleans",
    difficulty: "easy",
    mode: "us",
    points: [
      {
        label: "Jackson Square, French Quarter",
        lat: 29.9575,
        lng: -90.063
      },
      {
        label: "City Park",
        lat: 30.0005,
        lng: -90.0952
      },
      {
        label: "Audubon Park",
        lat: 29.9226,
        lng: -90.1263
      }
    ]
  },
  {
    name: "nashville",
    displayName: "Nashville",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Ryman Auditorium / Lower Broadway",
        lat: 36.1612,
        lng: -86.7775
      },
      {
        label: "Sylvan Park / The Nations",
        lat: 36.155,
        lng: -86.835
      },
      {
        label: "Inglewood",
        lat: 36.195,
        lng: -86.725
      }
    ]
  },
  {
    name: "las-vegas",
    displayName: "Las Vegas",
    difficulty: "easy",
    mode: "us",
    points: [
      {
        label: "The Strip (Bellagio)",
        lat: 36.1126,
        lng: -115.1767
      },
      {
        label: "Downtown Las Vegas / Fremont Street",
        lat: 36.1699,
        lng: -115.1398
      },
      {
        label: "Sunrise Manor",
        lat: 36.1725,
        lng: -115.085
      }
    ]
  },
  {
    name: "charlotte",
    displayName: "Charlotte",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Uptown Charlotte",
        lat: 35.2251,
        lng: -80.8434
      },
      {
        label: "Freedom Park",
        lat: 35.193,
        lng: -80.839
      },
      {
        label: "NoDa Arts District",
        lat: 35.2447,
        lng: -80.8028
      }
    ]
  },
  {
    name: "pittsburgh",
    displayName: "Pittsburgh",
    difficulty: "easy",
    mode: "us",
    points: [
      {
        label: "Point State Park",
        lat: 40.4423,
        lng: -80.0112
      },
      {
        label: "Schenley Park / Phipps Conservatory",
        lat: 40.4344,
        lng: -79.9425
      },
      {
        label: "Polish Hill / Bloomfield",
        lat: 40.4614,
        lng: -79.9614
      }
    ]
  },
  {
    name: "salt-lake-city",
    displayName: "Salt Lake City",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Temple Square",
        lat: 40.7707,
        lng: -111.8911
      },
      {
        label: "University of Utah",
        lat: 40.7649,
        lng: -111.8421
      },
      {
        label: "Sugar House",
        lat: 40.7226,
        lng: -111.8563
      }
    ]
  },
  {
    name: "indianapolis",
    displayName: "Indianapolis",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Monument Circle",
        lat: 39.7685,
        lng: -86.158
      },
      {
        label: "Indianapolis Motor Speedway",
        lat: 39.795,
        lng: -86.2339
      },
      {
        label: "Crown Hill Cemetery",
        lat: 39.8103,
        lng: -86.1633
      }
    ]
  },
  {
    name: "kansas-city",
    displayName: "Kansas City",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Power & Light District",
        lat: 39.0392,
        lng: -94.5908
      },
      {
        label: "North Kansas City",
        lat: 39.16,
        lng: -94.575
      },
      {
        label: "Historic Northeast / KC Museum",
        lat: 39.1128,
        lng: -94.5342
      }
    ]
  },
  {
    name: "st-louis",
    displayName: "St. Louis",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Gateway Arch",
        lat: 38.6247,
        lng: -90.1848
      },
      {
        label: "Forest Park / St. Louis Zoo",
        lat: 38.6376,
        lng: -90.2896
      },
      {
        label: "Tower Grove Park",
        lat: 38.6103,
        lng: -90.2298
      }
    ]
  },
  {
    name: "sacramento",
    displayName: "Sacramento",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "California State Capitol",
        lat: 38.5765,
        lng: -121.4934
      },
      {
        label: "Cal Expo / American River Parkway",
        lat: 38.6058,
        lng: -121.4453
      },
      {
        label: "Sacramento State University",
        lat: 38.5606,
        lng: -121.4238
      }
    ]
  },
  {
    name: "new-york-global",
    displayName: "New York, USA",
    difficulty: "easy",
    mode: "global",
    country: "United States",
    points: [
      {
        label: "Battery Park, Lower Manhattan",
        lat: 40.7026,
        lng: -74.0164
      },
      {
        label: "Central Park",
        lat: 40.7829,
        lng: -73.9654
      },
      {
        label: "Empire State Building",
        lat: 40.7484,
        lng: -73.9857
      }
    ]
  },
  {
    name: "san-francisco-global",
    displayName: "San Francisco, USA",
    difficulty: "easy",
    mode: "global",
    country: "United States",
    points: [
      {
        label: "Embarcadero / Financial District",
        lat: 37.7951,
        lng: -122.3965
      },
      {
        label: "Golden Gate Bridge",
        lat: 37.8199,
        lng: -122.4783
      },
      {
        label: "Golden Gate Park / de Young Museum",
        lat: 37.7694,
        lng: -122.4862
      }
    ]
  },
  {
    name: "boston-global",
    displayName: "Boston, USA",
    difficulty: "medium",
    mode: "global",
    country: "United States",
    points: [
      {
        label: "Downtown Boston / Government Center",
        lat: 42.3601,
        lng: -71.0589
      },
      {
        label: "Fenway Park",
        lat: 42.3467,
        lng: -71.0972
      },
      {
        label: "Harvard University",
        lat: 42.377,
        lng: -71.1167
      }
    ]
  },
  {
    name: "philadelphia-global",
    displayName: "Philadelphia, USA",
    difficulty: "hard",
    mode: "global",
    country: "United States",
    points: [
      {
        label: "Independence Hall",
        lat: 39.9496,
        lng: -75.1503
      },
      {
        label: "Philadelphia Zoo",
        lat: 39.9736,
        lng: -75.1911
      },
      {
        label: "South Philly Sports Complex",
        lat: 39.9061,
        lng: -75.1665
      }
    ]
  },
  {
    name: "los-angeles-global",
    displayName: "Los Angeles, USA",
    difficulty: "medium",
    mode: "global",
    country: "United States",
    points: [
      {
        label: "Crypto.com Arena / LA Live",
        lat: 34.043,
        lng: -118.2673
      },
      {
        label: "Griffith Observatory",
        lat: 34.1184,
        lng: -118.3004
      },
      {
        label: "Dodger Stadium",
        lat: 34.0739,
        lng: -118.24
      }
    ]
  },
  {
    name: "houston-global",
    displayName: "Houston, USA",
    difficulty: "hard",
    mode: "global",
    country: "United States",
    points: [
      {
        label: "Downtown Houston",
        lat: 29.7563,
        lng: -95.3568
      },
      {
        label: "Hermann Park / Houston Zoo",
        lat: 29.7174,
        lng: -95.3903
      },
      {
        label: "Uptown Houston / The Galleria",
        lat: 29.7396,
        lng: -95.4613
      }
    ]
  },
  {
    name: "venice",
    displayName: "Venice, Italy",
    difficulty: "easy",
    mode: "global",
    country: "Italy",
    points: [
      {
        label: "Grand Canal",
        lat: 45.4342,
        lng: 12.3388
      },
      {
        label: "Rialto Bridge",
        lat: 45.438,
        lng: 12.3358
      },
      {
        label: "Santa Maria della Salute",
        lat: 45.431,
        lng: 12.3339
      }
    ]
  },
  {
    name: "dubai",
    displayName: "Dubai, UAE",
    difficulty: "easy",
    mode: "global",
    country: "UAE",
    points: [
      {
        label: "Burj Al Arab / Jumeirah Beach",
        lat: 25.1412,
        lng: 55.1853
      },
      {
        label: "Burj Khalifa / Downtown Dubai",
        lat: 25.1972,
        lng: 55.2744
      },
      {
        label: "Dubai International Airport",
        lat: 25.2532,
        lng: 55.3657
      }
    ]
  },
  {
    name: "rio-de-janeiro",
    displayName: "Rio de Janeiro, Brazil",
    difficulty: "easy",
    mode: "global",
    country: "Brazil",
    points: [
      {
        label: "Christ the Redeemer",
        lat: -22.9519,
        lng: -43.2105
      },
      {
        label: "Copacabana Beach",
        lat: -22.9711,
        lng: -43.1822
      },
      {
        label: "Maracan\xE3 Stadium",
        lat: -22.9122,
        lng: -43.2302
      }
    ]
  },
  {
    name: "sydney",
    displayName: "Sydney, Australia",
    difficulty: "easy",
    mode: "global",
    country: "Australia",
    points: [
      {
        label: "Sydney Opera House",
        lat: -33.8568,
        lng: 151.2153
      },
      {
        label: "Bondi Beach",
        lat: -33.8908,
        lng: 151.2743
      },
      {
        label: "Manly Beach",
        lat: -33.7969,
        lng: 151.2854
      }
    ]
  },
  {
    name: "amsterdam",
    displayName: "Amsterdam, Netherlands",
    difficulty: "easy",
    mode: "global",
    country: "Netherlands",
    points: [
      {
        label: "Dam Square",
        lat: 52.3702,
        lng: 4.8952
      },
      {
        label: "Amsterdam Zuidas",
        lat: 52.34,
        lng: 4.85
      },
      {
        label: "IJburg",
        lat: 52.355,
        lng: 5.01
      }
    ]
  },
  {
    name: "male",
    displayName: "Mal\xE9, Maldives",
    difficulty: "easy",
    mode: "global",
    country: "Maldives",
    points: [
      {
        label: "Republic Square (Jumhooree Maidan)",
        lat: 4.1755,
        lng: 73.5093
      },
      {
        label: "Velana International Airport, Hulhul\xE9",
        lat: 4.1918,
        lng: 73.529
      },
      {
        label: "Hulhumal\xE9 (north end)",
        lat: 4.22,
        lng: 73.543
      }
    ]
  },
  {
    name: "cape-town",
    displayName: "Cape Town, South Africa",
    difficulty: "medium",
    mode: "global",
    country: "South Africa",
    points: [
      {
        label: "City Bowl / Company\u2019s Garden",
        lat: -33.9328,
        lng: 18.4173
      },
      {
        label: "Table Mountain Cableway",
        lat: -33.9628,
        lng: 18.4098
      },
      {
        label: "Camps Bay Beach",
        lat: -33.95,
        lng: 18.3775
      }
    ]
  },
  {
    name: "istanbul",
    displayName: "Istanbul, Turkey",
    difficulty: "easy",
    mode: "global",
    country: "Turkey",
    points: [
      {
        label: "Hagia Sophia",
        lat: 41.0082,
        lng: 28.9784
      },
      {
        label: "Ortak\xF6y / Bosphorus Bridge",
        lat: 41.0473,
        lng: 29.0271
      },
      {
        label: "Kad\u0131k\xF6y",
        lat: 40.9833,
        lng: 29.0333
      }
    ]
  },
  {
    name: "hong-kong",
    displayName: "Hong Kong",
    difficulty: "easy",
    mode: "global",
    points: [
      {
        label: "Victoria Harbour, Central",
        lat: 22.2793,
        lng: 114.1628
      },
      {
        label: "Sha Tin",
        lat: 22.3771,
        lng: 114.1955
      },
      {
        label: "Kennedy Town",
        lat: 22.281,
        lng: 114.1288
      }
    ]
  },
  {
    name: "barcelona",
    displayName: "Barcelona, Spain",
    difficulty: "easy",
    mode: "global",
    country: "Spain",
    points: [
      {
        label: "Passeig de Gr\xE0cia",
        lat: 41.3874,
        lng: 2.1686
      },
      {
        label: "Camp Nou Stadium",
        lat: 41.3809,
        lng: 2.1228
      },
      {
        label: "Park G\xFCell",
        lat: 41.4145,
        lng: 2.1527
      }
    ]
  },
  {
    name: "paris",
    displayName: "Paris, France",
    difficulty: "easy",
    mode: "global",
    country: "France",
    points: [
      {
        label: "La Villette",
        lat: 48.8963,
        lng: 2.3822
      },
      {
        label: "Eiffel Tower",
        lat: 48.8584,
        lng: 2.2945
      },
      {
        label: "Bercy",
        lat: 48.8388,
        lng: 2.3775
      }
    ]
  },
  {
    name: "moscow",
    displayName: "Moscow, Russia",
    difficulty: "easy",
    mode: "global",
    country: "Russia",
    points: [
      {
        label: "Red Square",
        lat: 55.752,
        lng: 37.6175
      },
      {
        label: "Moscow State University",
        lat: 55.7033,
        lng: 37.5303
      },
      {
        label: "VDNKh Exhibition Park",
        lat: 55.8163,
        lng: 37.6407
      }
    ]
  },
  {
    name: "tokyo",
    displayName: "Tokyo, Japan",
    difficulty: "easy",
    mode: "global",
    country: "Japan",
    points: [
      {
        label: "Tokyo Imperial Palace",
        lat: 35.6852,
        lng: 139.7528
      },
      {
        label: "Senso-ji Temple, Asakusa",
        lat: 35.7148,
        lng: 139.7967
      },
      {
        label: "Shibuya Crossing",
        lat: 35.6595,
        lng: 139.7004
      }
    ]
  },
  {
    name: "bangkok",
    displayName: "Bangkok, Thailand",
    difficulty: "medium",
    mode: "global",
    country: "Thailand",
    points: [
      {
        label: "Grand Palace",
        lat: 13.7527,
        lng: 100.493
      },
      {
        label: "Chatuchak Park",
        lat: 13.7999,
        lng: 100.5502
      },
      {
        label: "Sukhumvit / Asok",
        lat: 13.7367,
        lng: 100.56
      }
    ]
  },
  {
    name: "buenos-aires",
    displayName: "Buenos Aires, Argentina",
    difficulty: "medium",
    mode: "global",
    country: "Argentina",
    points: [
      {
        label: "Plaza de Mayo",
        lat: -34.6084,
        lng: -58.3732
      },
      {
        label: "Palermo Woods",
        lat: -34.575,
        lng: -58.4175
      },
      {
        label: "Belgrano",
        lat: -34.5627,
        lng: -58.4583
      }
    ]
  },
  {
    name: "seoul",
    displayName: "Seoul, South Korea",
    difficulty: "medium",
    mode: "global",
    country: "South Korea",
    points: [
      {
        label: "Seoul City Hall / Gwanghwamun Square",
        lat: 37.5665,
        lng: 126.978
      },
      {
        label: "Lotte World Tower, Jamsil",
        lat: 37.5125,
        lng: 127.1025
      },
      {
        label: "Hongdae / Mapo",
        lat: 37.5563,
        lng: 126.9236
      }
    ]
  },
  {
    name: "mumbai",
    displayName: "Mumbai, India",
    difficulty: "medium",
    mode: "global",
    country: "India",
    points: [
      {
        label: "Gateway of India",
        lat: 18.922,
        lng: 72.8347
      },
      {
        label: "Bandra\u2013Worli Sea Link",
        lat: 19.035,
        lng: 72.82
      },
      {
        label: "Dadar",
        lat: 19.0178,
        lng: 72.8478
      }
    ]
  },
  {
    name: "singapore",
    displayName: "Singapore",
    difficulty: "easy",
    mode: "global",
    points: [
      {
        label: "Marina Bay Sands",
        lat: 1.2836,
        lng: 103.8607
      },
      {
        label: "Sentosa Island",
        lat: 1.254,
        lng: 103.8238
      },
      {
        label: "Toa Payoh",
        lat: 1.3343,
        lng: 103.8563
      }
    ]
  },
  {
    name: "beijing",
    displayName: "Beijing, China",
    difficulty: "easy",
    mode: "global",
    country: "China",
    points: [
      {
        label: "Forbidden City",
        lat: 39.9163,
        lng: 116.3972
      },
      {
        label: "Beijing CBD / China World Trade Center",
        lat: 39.9086,
        lng: 116.4614
      },
      {
        label: "Beijing National Stadium (Bird's Nest)",
        lat: 39.9928,
        lng: 116.3975
      }
    ]
  },
  {
    name: "auckland",
    displayName: "Auckland, New Zealand",
    difficulty: "hard",
    mode: "global",
    country: "New Zealand",
    points: [
      {
        label: "Sky Tower",
        lat: -36.8485,
        lng: 174.7633
      },
      {
        label: "One Tree Hill / Cornwall Park",
        lat: -36.9008,
        lng: 174.7827
      },
      {
        label: "Mission Bay",
        lat: -36.8469,
        lng: 174.8264
      }
    ]
  },
  {
    name: "toronto",
    displayName: "Toronto, Canada",
    difficulty: "hard",
    mode: "global",
    country: "Canada",
    points: [
      {
        label: "Downtown Toronto / CN Tower area",
        lat: 43.6511,
        lng: -79.3809
      },
      {
        label: "The Beaches",
        lat: 43.6706,
        lng: -79.2952
      },
      {
        label: "High Park",
        lat: 43.6465,
        lng: -79.4637
      }
    ]
  },
  {
    name: "mexico-city",
    displayName: "Mexico City, Mexico",
    difficulty: "medium",
    mode: "global",
    country: "Mexico",
    points: [
      {
        label: "Z\xF3calo",
        lat: 19.4326,
        lng: -99.1332
      },
      {
        label: "Chapultepec Castle & Park",
        lat: 19.4204,
        lng: -99.1817
      },
      {
        label: "Coyoac\xE1n",
        lat: 19.3467,
        lng: -99.1618
      }
    ]
  },
  {
    name: "berlin",
    displayName: "Berlin, Germany",
    difficulty: "medium",
    mode: "global",
    country: "Germany",
    points: [
      {
        label: "Alexanderplatz",
        lat: 52.52,
        lng: 13.405
      },
      {
        label: "Tempelhofer Feld",
        lat: 52.4875,
        lng: 13.4247
      },
      {
        label: "Olympiastadion",
        lat: 52.5147,
        lng: 13.2394
      }
    ]
  },
  {
    name: "madrid",
    displayName: "Madrid, Spain",
    difficulty: "medium",
    mode: "global",
    country: "Spain",
    points: [
      {
        label: "Puerta del Sol",
        lat: 40.4168,
        lng: -3.7038
      },
      {
        label: "Santiago Bernab\xE9u Stadium",
        lat: 40.4531,
        lng: -3.6883
      },
      {
        label: "Casa de Campo",
        lat: 40.42,
        lng: -3.7583
      }
    ]
  },
  {
    name: "johannesburg",
    displayName: "Johannesburg, South Africa",
    difficulty: "hard",
    mode: "global",
    country: "South Africa",
    points: [
      {
        label: "Downtown Johannesburg",
        lat: -26.2041,
        lng: 28.0473
      },
      {
        label: "Gold Reef City / Soweto",
        lat: -26.2378,
        lng: 27.9926
      },
      {
        label: "Sandton",
        lat: -26.1076,
        lng: 28.0567
      }
    ]
  },
  {
    name: "warsaw",
    displayName: "Warsaw, Poland",
    difficulty: "hard",
    mode: "global",
    country: "Poland",
    points: [
      {
        label: "Downtown Warsaw",
        lat: 52.2297,
        lng: 21.0122
      },
      {
        label: "Praga District",
        lat: 52.2547,
        lng: 21.0397
      },
      {
        label: "Warsaw Chopin Airport",
        lat: 52.1657,
        lng: 20.9671
      }
    ]
  },
  {
    name: "brussels",
    displayName: "Brussels, Belgium",
    difficulty: "hard",
    mode: "global",
    country: "Belgium",
    points: [
      {
        label: "Grand Place",
        lat: 50.8503,
        lng: 4.3517
      },
      {
        label: "Atomium",
        lat: 50.8949,
        lng: 4.3415
      },
      {
        label: "Uccle",
        lat: 50.8014,
        lng: 4.3378
      }
    ]
  },
  {
    name: "lagos",
    displayName: "Lagos, Nigeria",
    difficulty: "hard",
    mode: "global",
    country: "Nigeria",
    points: [
      {
        label: "Lagos Island",
        lat: 6.5244,
        lng: 3.3792
      },
      {
        label: "National Theatre / Iganmu",
        lat: 6.4698,
        lng: 3.3778
      },
      {
        label: "Ikeja / GRA",
        lat: 6.5833,
        lng: 3.35
      }
    ]
  },
  {
    name: "nairobi",
    displayName: "Nairobi, Kenya",
    difficulty: "hard",
    mode: "global",
    country: "Kenya",
    points: [
      {
        label: "Nairobi CBD",
        lat: -1.2921,
        lng: 36.8219
      },
      {
        label: "Kibera",
        lat: -1.3133,
        lng: 36.782
      },
      {
        label: "Ngong Road / Dagoretti",
        lat: -1.3,
        lng: 36.75
      }
    ]
  },
  {
    name: "manila",
    displayName: "Manila, Philippines",
    difficulty: "hard",
    mode: "global",
    country: "Philippines",
    points: [
      {
        label: "Quiapo",
        lat: 14.5995,
        lng: 120.9842
      },
      {
        label: "SM Mall of Asia",
        lat: 14.5352,
        lng: 120.9822
      },
      {
        label: "Makati CBD",
        lat: 14.5547,
        lng: 121.0244
      }
    ]
  },
  {
    name: "baltimore",
    displayName: "Baltimore",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Inner Harbor",
        lat: 39.2856,
        lng: -76.6122
      },
      {
        label: "Fort McHenry",
        lat: 39.2627,
        lng: -76.5797
      },
      {
        label: "Johns Hopkins University",
        lat: 39.3299,
        lng: -76.6205
      }
    ]
  },
  {
    name: "providence",
    displayName: "Providence",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Downtown Providence / Waterplace Park",
        lat: 41.824,
        lng: -71.4128
      },
      {
        label: "Roger Williams Park",
        lat: 41.7793,
        lng: -71.4145
      },
      {
        label: "Pawtucket",
        lat: 41.8787,
        lng: -71.3826
      }
    ]
  },
  {
    name: "buffalo",
    displayName: "Buffalo",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Canalside / Buffalo Waterfront",
        lat: 42.8864,
        lng: -78.8784
      },
      {
        label: "Delaware Park / Buffalo Zoo",
        lat: 42.9339,
        lng: -78.8653
      },
      {
        label: "Cazenovia Park",
        lat: 42.8447,
        lng: -78.8163
      }
    ]
  },
  {
    name: "cleveland",
    displayName: "Cleveland",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Public Square / The Flats",
        lat: 41.4993,
        lng: -81.6944
      },
      {
        label: "Cleveland Metroparks Zoo",
        lat: 41.4636,
        lng: -81.7025
      },
      {
        label: "University Circle / Case Western",
        lat: 41.5044,
        lng: -81.6079
      }
    ]
  },
  {
    name: "cincinnati",
    displayName: "Cincinnati",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Downtown Cincinnati / Riverfront",
        lat: 39.1031,
        lng: -84.512
      },
      {
        label: "Cincinnati Zoo & Botanical Garden",
        lat: 39.1425,
        lng: -84.5054
      },
      {
        label: "Hyde Park, Cincinnati",
        lat: 39.1364,
        lng: -84.4547
      }
    ]
  },
  {
    name: "milwaukee",
    displayName: "Milwaukee",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Downtown Milwaukee / Lakefront",
        lat: 43.0389,
        lng: -87.9065
      },
      {
        label: "Bay View",
        lat: 42.9989,
        lng: -87.8973
      },
      {
        label: "American Family Field",
        lat: 43.028,
        lng: -87.9712
      }
    ]
  },
  {
    name: "louisville",
    displayName: "Louisville",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Downtown Louisville / Waterfront",
        lat: 38.2527,
        lng: -85.7585
      },
      {
        label: "Churchill Downs",
        lat: 38.202,
        lng: -85.7693
      },
      {
        label: "Cherokee Park",
        lat: 38.2415,
        lng: -85.6874
      }
    ]
  },
  {
    name: "memphis",
    displayName: "Memphis",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Beale Street / Downtown Memphis",
        lat: 35.1495,
        lng: -90.049
      },
      {
        label: "Memphis Zoo / Overton Park",
        lat: 35.1352,
        lng: -89.9853
      },
      {
        label: "South Memphis / Soulsville",
        lat: 35.0989,
        lng: -90.0128
      }
    ]
  },
  {
    name: "raleigh",
    displayName: "Raleigh",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Downtown Raleigh",
        lat: 35.7796,
        lng: -78.6382
      },
      {
        label: "NC State University",
        lat: 35.7847,
        lng: -78.6821
      },
      {
        label: "North Hills",
        lat: 35.8317,
        lng: -78.6389
      }
    ]
  },
  {
    name: "tampa",
    displayName: "Tampa",
    difficulty: "easy",
    mode: "us",
    points: [
      {
        label: "Downtown Tampa",
        lat: 27.9506,
        lng: -82.4572
      },
      {
        label: "Tampa International Airport",
        lat: 27.9756,
        lng: -82.5332
      },
      {
        label: "Seminole Heights",
        lat: 28.0064,
        lng: -82.4548
      }
    ]
  },
  {
    name: "orlando",
    displayName: "Orlando",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Downtown Orlando / Lake Eola",
        lat: 28.5421,
        lng: -81.379
      },
      {
        label: "Winter Park",
        lat: 28.6,
        lng: -81.3392
      },
      {
        label: "Conway",
        lat: 28.49,
        lng: -81.34
      }
    ]
  },
  {
    name: "oklahoma-city",
    displayName: "Oklahoma City",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Downtown Oklahoma City / Bricktown",
        lat: 35.4676,
        lng: -97.5164
      },
      {
        label: "State Capitol / Lincoln Terrace",
        lat: 35.51,
        lng: -97.49
      },
      {
        label: "Capitol Hill",
        lat: 35.42,
        lng: -97.5231
      }
    ]
  },
  {
    name: "albuquerque",
    displayName: "Albuquerque",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Downtown Albuquerque",
        lat: 35.0844,
        lng: -106.6504
      },
      {
        label: "Nob Hill",
        lat: 35.0819,
        lng: -106.6122
      },
      {
        label: "Albuquerque International Sunport",
        lat: 35.0402,
        lng: -106.6091
      }
    ]
  },
  {
    name: "el-paso",
    displayName: "El Paso",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Downtown El Paso / Rio Grande border",
        lat: 31.7587,
        lng: -106.4869
      },
      {
        label: "Fort Bliss",
        lat: 31.795,
        lng: -106.455
      },
      {
        label: "Mission Valley",
        lat: 31.728,
        lng: -106.46
      }
    ]
  },
  {
    name: "boise",
    displayName: "Boise",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Downtown Boise",
        lat: 43.615,
        lng: -116.2023
      },
      {
        label: "West Boise / Towne Square",
        lat: 43.6295,
        lng: -116.2843
      },
      {
        label: "Boise Airport",
        lat: 43.5644,
        lng: -116.2228
      }
    ]
  },
  {
    name: "london",
    displayName: "London, England",
    difficulty: "easy",
    mode: "global",
    country: "England",
    points: [
      {
        label: "Westminster / Big Ben",
        lat: 51.5007,
        lng: -0.1246
      },
      {
        label: "Tower Bridge",
        lat: 51.5055,
        lng: -0.0754
      },
      {
        label: "Canary Wharf, Isle of Dogs",
        lat: 51.5054,
        lng: -0.0235
      }
    ]
  },
  {
    name: "cairo",
    displayName: "Cairo, Egypt",
    difficulty: "easy",
    mode: "global",
    country: "Egypt",
    points: [
      {
        label: "Tahrir Square",
        lat: 30.0444,
        lng: 31.2357
      },
      {
        label: "Pyramids of Giza",
        lat: 29.9792,
        lng: 31.1342
      },
      {
        label: "Heliopolis",
        lat: 30.0808,
        lng: 31.3238
      }
    ]
  },
  {
    name: "rome",
    displayName: "Rome, Italy",
    difficulty: "easy",
    mode: "global",
    country: "Italy",
    points: [
      {
        label: "Colosseum",
        lat: 41.8902,
        lng: 12.4922
      },
      {
        label: "St. Peter's Basilica, Vatican City",
        lat: 41.9022,
        lng: 12.4539
      },
      {
        label: "Garbatella",
        lat: 41.86,
        lng: 12.49
      }
    ]
  },
  {
    name: "stockholm",
    displayName: "Stockholm, Sweden",
    difficulty: "medium",
    mode: "global",
    country: "Sweden",
    points: [
      {
        label: "Gamla Stan (Old Town)",
        lat: 59.3251,
        lng: 18.0711
      },
      {
        label: "Solna / Friends Arena",
        lat: 59.3728,
        lng: 17.9737
      },
      {
        label: "Nacka",
        lat: 59.31,
        lng: 18.1642
      }
    ]
  },
  {
    name: "doha",
    displayName: "Doha, Qatar",
    difficulty: "medium",
    mode: "global",
    country: "Qatar",
    points: [
      {
        label: "Doha Corniche / West Bay",
        lat: 25.2854,
        lng: 51.531
      },
      {
        label: "Katara Cultural Village",
        lat: 25.3592,
        lng: 51.5286
      },
      {
        label: "Hamad International Airport",
        lat: 25.2609,
        lng: 51.6138
      }
    ]
  },
  {
    name: "ho-chi-minh-city",
    displayName: "Ho Chi Minh City, Vietnam",
    difficulty: "medium",
    mode: "global",
    country: "Vietnam",
    points: [
      {
        label: "B\u1EBFn Th\xE0nh Market, District 1",
        lat: 10.7725,
        lng: 106.698
      },
      {
        label: "T\xE2n S\u01A1n Nh\u1EA5t International Airport",
        lat: 10.8188,
        lng: 106.652
      },
      {
        label: "Ph\xFA M\u1EF9 H\u01B0ng, District 7",
        lat: 10.7295,
        lng: 106.7193
      }
    ]
  },
  {
    name: "shanghai",
    displayName: "Shanghai, China",
    difficulty: "easy",
    mode: "global",
    country: "China",
    points: [
      {
        label: "The Bund",
        lat: 31.2397,
        lng: 121.49
      },
      {
        label: "Xujiahui",
        lat: 31.1948,
        lng: 121.4368
      },
      {
        label: "Changning District",
        lat: 31.2204,
        lng: 121.4098
      }
    ]
  },
  {
    name: "vienna",
    displayName: "Vienna, Austria",
    difficulty: "hard",
    mode: "global",
    country: "Austria",
    points: [
      {
        label: "St. Stephen's Cathedral, Stephansplatz",
        lat: 48.2085,
        lng: 16.3731
      },
      {
        label: "Sch\xF6nbrunn Palace",
        lat: 48.1858,
        lng: 16.3122
      },
      {
        label: "Donauinsel (Danube Island)",
        lat: 48.235,
        lng: 16.42
      }
    ]
  },
  {
    name: "copenhagen",
    displayName: "Copenhagen, Denmark",
    difficulty: "hard",
    mode: "global",
    country: "Denmark",
    points: [
      {
        label: "Nyhavn",
        lat: 55.6795,
        lng: 12.591
      },
      {
        label: "\xD8restad / Amager",
        lat: 55.6297,
        lng: 12.5787
      },
      {
        label: "Hellerup",
        lat: 55.7333,
        lng: 12.5667
      }
    ]
  },
  {
    name: "dublin",
    displayName: "Dublin, Ireland",
    difficulty: "medium",
    mode: "global",
    country: "Ireland",
    points: [
      {
        label: "O'Connell Street",
        lat: 53.3498,
        lng: -6.2603
      },
      {
        label: "Phoenix Park",
        lat: 53.3556,
        lng: -6.3297
      },
      {
        label: "Dublin Airport",
        lat: 53.4213,
        lng: -6.2701
      }
    ]
  },
  {
    name: "lisbon",
    displayName: "Lisbon, Portugal",
    difficulty: "medium",
    mode: "global",
    country: "Portugal",
    points: [
      {
        label: "Pra\xE7a do Com\xE9rcio",
        lat: 38.7071,
        lng: -9.1364
      },
      {
        label: "Bel\xE9m Tower",
        lat: 38.6916,
        lng: -9.216
      },
      {
        label: "Lisbon Airport",
        lat: 38.7756,
        lng: -9.1354
      }
    ]
  },
  {
    name: "zurich",
    displayName: "Z\xFCrich, Switzerland",
    difficulty: "hard",
    mode: "global",
    country: "Switzerland",
    points: [
      {
        label: "Bahnhofstrasse",
        lat: 47.3769,
        lng: 8.5417
      },
      {
        label: "Lake Z\xFCrich shoreline",
        lat: 47.3467,
        lng: 8.5626
      },
      {
        label: "Z\xFCrich Oerlikon",
        lat: 47.4114,
        lng: 8.5478
      }
    ]
  },
  {
    name: "athens",
    displayName: "Athens, Greece",
    difficulty: "medium",
    mode: "global",
    country: "Greece",
    points: [
      {
        label: "Acropolis",
        lat: 37.9715,
        lng: 23.7257
      },
      {
        label: "Palaio Faliro",
        lat: 37.9236,
        lng: 23.7078
      },
      {
        label: "Marousi / OAKA Olympic Complex",
        lat: 38.0294,
        lng: 23.7797
      }
    ]
  },
  {
    name: "taipei",
    displayName: "Taipei, Taiwan",
    difficulty: "hard",
    mode: "global",
    country: "Taiwan",
    points: [
      {
        label: "Taipei 101",
        lat: 25.033,
        lng: 121.5654
      },
      {
        label: "National Palace Museum",
        lat: 25.1023,
        lng: 121.5486
      },
      {
        label: "Ximending",
        lat: 25.0421,
        lng: 121.5079
      }
    ]
  },
  {
    name: "havana",
    displayName: "Havana, Cuba",
    difficulty: "medium",
    mode: "global",
    country: "Cuba",
    points: [
      {
        label: "Malec\xF3n / Old Havana",
        lat: 23.1367,
        lng: -82.3589
      },
      {
        label: "Miramar",
        lat: 23.1092,
        lng: -82.4297
      },
      {
        label: "Guanabacoa",
        lat: 23.1167,
        lng: -82.3
      }
    ]
  },
  {
    name: "prague",
    displayName: "Prague, Czech Republic",
    difficulty: "medium",
    mode: "global",
    country: "Czech Republic",
    points: [
      {
        label: "Charles Bridge / Old Town",
        lat: 50.0865,
        lng: 14.4114
      },
      {
        label: "Prague Zoo",
        lat: 50.1176,
        lng: 14.4079
      },
      {
        label: "Mod\u0159any",
        lat: 50.0064,
        lng: 14.4083
      }
    ]
  },
  {
    name: "budapest",
    displayName: "Budapest, Hungary",
    difficulty: "medium",
    mode: "global",
    country: "Hungary",
    points: [
      {
        label: "Chain Bridge / Danube",
        lat: 47.4979,
        lng: 19.0402
      },
      {
        label: "Heroes' Square / City Park",
        lat: 47.5147,
        lng: 19.0776
      },
      {
        label: "\xD3buda",
        lat: 47.535,
        lng: 19.035
      }
    ]
  },
  {
    name: "guangzhou",
    displayName: "Guangzhou, China",
    difficulty: "hard",
    mode: "global",
    country: "China",
    points: [
      {
        label: "Canton Tower / Pearl River",
        lat: 23.1066,
        lng: 113.3247
      },
      {
        label: "Haizhu Lake Wetland Park",
        lat: 23.075,
        lng: 113.24
      },
      {
        label: "Baiyun Mountain",
        lat: 23.1867,
        lng: 113.2967
      }
    ]
  },
  {
    name: "chengdu",
    displayName: "Chengdu, China",
    difficulty: "hard",
    mode: "global",
    country: "China",
    points: [
      {
        label: "Tianfu Square",
        lat: 30.6586,
        lng: 104.0647
      },
      {
        label: "Sichuan University (Wangjiang Campus)",
        lat: 30.6339,
        lng: 104.0847
      },
      {
        label: "Chengdu Zoo",
        lat: 30.6969,
        lng: 104.0967
      }
    ]
  },
  {
    name: "new-delhi",
    displayName: "New Delhi, India",
    difficulty: "medium",
    mode: "global",
    country: "India",
    points: [
      {
        label: "India Gate / Rajpath",
        lat: 28.6129,
        lng: 77.2295
      },
      {
        label: "Red Fort",
        lat: 28.6562,
        lng: 77.241
      },
      {
        label: "Hauz Khas Village",
        lat: 28.5535,
        lng: 77.201
      }
    ]
  },
  {
    name: "chennai",
    displayName: "Chennai, India",
    difficulty: "hard",
    mode: "global",
    country: "India",
    points: [
      {
        label: "Marina Beach",
        lat: 13.05,
        lng: 80.2824
      },
      {
        label: "T. Nagar",
        lat: 13.0418,
        lng: 80.2341
      },
      {
        label: "Anna Nagar",
        lat: 13.085,
        lng: 80.2101
      }
    ]
  },
  {
    name: "jakarta",
    displayName: "Jakarta, Indonesia",
    difficulty: "hard",
    mode: "global",
    country: "Indonesia",
    points: [
      {
        label: "National Monument (Monas)",
        lat: -6.1754,
        lng: 106.8272
      },
      {
        label: "Ancol Dreamland",
        lat: -6.1223,
        lng: 106.8317
      },
      {
        label: "Senayan / GBK Stadium",
        lat: -6.2186,
        lng: 106.8022
      }
    ]
  },
  {
    name: "santiago",
    displayName: "Santiago, Chile",
    difficulty: "hard",
    mode: "global",
    country: "Chile",
    points: [
      {
        label: "Plaza de Armas",
        lat: -33.4372,
        lng: -70.6506
      },
      {
        label: "Estadio Nacional",
        lat: -33.4636,
        lng: -70.6119
      },
      {
        label: "Providencia",
        lat: -33.426,
        lng: -70.6088
      }
    ]
  },
  {
    name: "lima",
    displayName: "Lima, Peru",
    difficulty: "hard",
    mode: "global",
    country: "Peru",
    points: [
      {
        label: "Plaza Mayor de Lima",
        lat: -12.0464,
        lng: -77.0428
      },
      {
        label: "San Isidro",
        lat: -12.0985,
        lng: -77.0335
      },
      {
        label: "Bellavista, Callao",
        lat: -12.0567,
        lng: -77.1
      }
    ]
  },
  {
    name: "bogota",
    displayName: "Bogot\xE1, Colombia",
    difficulty: "hard",
    mode: "global",
    country: "Colombia",
    points: [
      {
        label: "Plaza de Bol\xEDvar",
        lat: 4.5981,
        lng: -74.0758
      },
      {
        label: "Parque Sim\xF3n Bol\xEDvar",
        lat: 4.6584,
        lng: -74.093
      },
      {
        label: "Chapinero",
        lat: 4.6483,
        lng: -74.0648
      }
    ]
  },
  {
    name: "dhaka",
    displayName: "Dhaka, Bangladesh",
    difficulty: "hard",
    mode: "global",
    country: "Bangladesh",
    points: [
      {
        label: "Mirpur",
        lat: 23.8069,
        lng: 90.3687
      },
      {
        label: "Hatirjheel / Gulshan Lake",
        lat: 23.7808,
        lng: 90.4147
      },
      {
        label: "Hazrat Shahjalal International Airport",
        lat: 23.8433,
        lng: 90.3978
      }
    ]
  },
  {
    name: "san-jose",
    displayName: "San Jose",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Downtown San Jose / Plaza de C\xE9sar Ch\xE1vez",
        lat: 37.3327,
        lng: -121.8896
      },
      {
        label: "SAP Center",
        lat: 37.3327,
        lng: -121.9012
      },
      {
        label: "San Jose Mineta International Airport",
        lat: 37.3639,
        lng: -121.9289
      }
    ]
  },
  {
    name: "spokane",
    displayName: "Spokane",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Downtown Spokane / Riverfront Park",
        lat: 47.6588,
        lng: -117.426
      },
      {
        label: "Gonzaga University",
        lat: 47.6677,
        lng: -117.4021
      },
      {
        label: "Spokane International Airport",
        lat: 47.6198,
        lng: -117.5336
      }
    ]
  },
  {
    name: "cheyenne",
    displayName: "Cheyenne",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Downtown Cheyenne",
        lat: 41.14,
        lng: -104.8202
      },
      {
        label: "Cheyenne Frontier Days Park",
        lat: 41.1461,
        lng: -104.7986
      },
      {
        label: "Cheyenne Regional Airport",
        lat: 41.1557,
        lng: -104.8117
      }
    ]
  },
  {
    name: "santa-fe",
    displayName: "Santa Fe",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Santa Fe Plaza",
        lat: 35.687,
        lng: -105.9378
      },
      {
        label: "Canyon Road Arts District",
        lat: 35.6858,
        lng: -105.9236
      },
      {
        label: "Santa Fe Regional Airport",
        lat: 35.6167,
        lng: -106.0892
      }
    ]
  },
  {
    name: "omaha",
    displayName: "Omaha",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Downtown Omaha / Old Market",
        lat: 41.2565,
        lng: -95.9345
      },
      {
        label: "Henry Doorly Zoo",
        lat: 41.2334,
        lng: -95.9339
      },
      {
        label: "Eppley Airfield",
        lat: 41.3032,
        lng: -95.894
      }
    ]
  },
  {
    name: "des-moines",
    displayName: "Des Moines",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Downtown Des Moines",
        lat: 41.5868,
        lng: -93.625
      },
      {
        label: "Iowa State Capitol",
        lat: 41.591,
        lng: -93.6034
      },
      {
        label: "Des Moines International Airport",
        lat: 41.534,
        lng: -93.6631
      }
    ]
  },
  {
    name: "madison",
    displayName: "Madison",
    difficulty: "easy",
    mode: "us",
    points: [
      {
        label: "Wisconsin State Capitol / Isthmus",
        lat: 43.0747,
        lng: -89.3844
      },
      {
        label: "UW\u2013Madison / Lake Mendota",
        lat: 43.0766,
        lng: -89.4125
      },
      {
        label: "Dane County Regional Airport",
        lat: 43.1399,
        lng: -89.3375
      }
    ]
  },
  {
    name: "norfolk",
    displayName: "Norfolk",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Downtown Norfolk / Waterside",
        lat: 36.8508,
        lng: -76.2859
      },
      {
        label: "Naval Station Norfolk",
        lat: 36.9312,
        lng: -76.3078
      },
      {
        label: "Norfolk International Airport",
        lat: 36.8946,
        lng: -76.2012
      }
    ]
  },
  {
    name: "savannah",
    displayName: "Savannah",
    difficulty: "easy",
    mode: "us",
    points: [
      {
        label: "Forsyth Park",
        lat: 32.0721,
        lng: -81.0952
      },
      {
        label: "Historic District / River Street",
        lat: 32.0809,
        lng: -81.0912
      },
      {
        label: "Savannah/Hilton Head International Airport",
        lat: 32.1276,
        lng: -81.2021
      }
    ]
  },
  {
    name: "san-juan",
    displayName: "San Juan",
    difficulty: "easy",
    mode: "us",
    points: [
      {
        label: "Old San Juan / Castillo San Felipe del Morro",
        lat: 18.4712,
        lng: -66.1246
      },
      {
        label: "Condado",
        lat: 18.4586,
        lng: -66.0755
      },
      {
        label: "Luis Mu\xF1oz Mar\xEDn International Airport",
        lat: 18.4394,
        lng: -66.0018
      }
    ]
  },
  {
    name: "kuala-lumpur",
    displayName: "Kuala Lumpur, Malaysia",
    difficulty: "hard",
    mode: "global",
    country: "Malaysia",
    points: [
      {
        label: "Petronas Towers",
        lat: 3.1579,
        lng: 101.7116
      },
      {
        label: "Merdeka Square",
        lat: 3.1478,
        lng: 101.6944
      }
    ]
  },
  {
    name: "karachi",
    displayName: "Karachi, Pakistan",
    difficulty: "hard",
    mode: "global",
    country: "Pakistan",
    points: [
      {
        label: "Mazar-e-Quaid (Jinnah's Mausoleum)",
        lat: 24.8615,
        lng: 67.0303
      },
      {
        label: "Clifton Beach",
        lat: 24.8007,
        lng: 67.0294
      }
    ]
  },
  {
    name: "colombo",
    displayName: "Colombo, Sri Lanka",
    difficulty: "hard",
    mode: "global",
    country: "Sri Lanka",
    points: [
      {
        label: "Galle Face Green",
        lat: 6.9224,
        lng: 79.8442
      },
      {
        label: "Colombo Fort",
        lat: 6.9344,
        lng: 79.8428
      }
    ]
  },
  {
    name: "almaty",
    displayName: "Almaty, Kazakhstan",
    difficulty: "hard",
    mode: "global",
    country: "Kazakhstan",
    points: [
      {
        label: "Republic Square",
        lat: 43.238,
        lng: 76.945
      },
      {
        label: "Kok Tobe Hill",
        lat: 43.2333,
        lng: 76.9694
      }
    ]
  },
  {
    name: "tehran",
    displayName: "Tehran, Iran",
    difficulty: "hard",
    mode: "global",
    country: "Iran",
    points: [
      {
        label: "Azadi Tower",
        lat: 35.6997,
        lng: 51.338
      },
      {
        label: "Valiasr Square",
        lat: 35.7038,
        lng: 51.4088
      }
    ]
  },
  {
    name: "riyadh",
    displayName: "Riyadh, Saudi Arabia",
    difficulty: "hard",
    mode: "global",
    country: "Saudi Arabia",
    points: [
      {
        label: "Kingdom Centre Tower",
        lat: 24.7116,
        lng: 46.6753
      },
      {
        label: "Al Faisaliah Tower",
        lat: 24.6912,
        lng: 46.6851
      }
    ]
  },
  {
    name: "casablanca",
    displayName: "Casablanca, Morocco",
    difficulty: "hard",
    mode: "global",
    country: "Morocco",
    points: [
      {
        label: "Hassan II Mosque",
        lat: 33.6086,
        lng: -7.6325
      },
      {
        label: "Place Mohammed V",
        lat: 33.5928,
        lng: -7.6184
      }
    ]
  },
  {
    name: "addis-ababa",
    displayName: "Addis Ababa, Ethiopia",
    difficulty: "hard",
    mode: "global",
    country: "Ethiopia",
    points: [
      {
        label: "Meskel Square",
        lat: 9.0107,
        lng: 38.7613
      },
      {
        label: "Piazza District",
        lat: 9.0359,
        lng: 38.7503
      }
    ]
  },
  {
    name: "accra",
    displayName: "Accra, Ghana",
    difficulty: "hard",
    mode: "global",
    country: "Ghana",
    points: [
      {
        label: "Black Star Square",
        lat: 5.5453,
        lng: -0.1935
      },
      {
        label: "Osu",
        lat: 5.556,
        lng: -0.1969
      }
    ]
  },
  {
    name: "kyiv",
    displayName: "Kyiv, Ukraine",
    difficulty: "hard",
    mode: "global",
    country: "Ukraine",
    points: [
      {
        label: "Maidan Nezalezhnosti",
        lat: 50.4501,
        lng: 30.5234
      },
      {
        label: "Kyiv Pechersk Lavra",
        lat: 50.4344,
        lng: 30.557
      }
    ]
  },
  {
    name: "bucharest",
    displayName: "Bucharest, Romania",
    difficulty: "hard",
    mode: "global",
    country: "Romania",
    points: [
      {
        label: "Palace of the Parliament",
        lat: 44.4268,
        lng: 26.0873
      },
      {
        label: "Her\u0103str\u0103u Park",
        lat: 44.4711,
        lng: 26.0784
      }
    ]
  },
  {
    name: "helsinki",
    displayName: "Helsinki, Finland",
    difficulty: "hard",
    mode: "global",
    country: "Finland",
    points: [
      {
        label: "Senate Square",
        lat: 60.1699,
        lng: 24.9524
      },
      {
        label: "Suomenlinna",
        lat: 60.1454,
        lng: 24.988
      }
    ]
  },
  {
    name: "oslo",
    displayName: "Oslo, Norway",
    difficulty: "hard",
    mode: "global",
    country: "Norway",
    points: [
      {
        label: "Oslo Opera House",
        lat: 59.9075,
        lng: 10.7529
      },
      {
        label: "Frogner Park (Vigeland)",
        lat: 59.927,
        lng: 10.7003
      }
    ]
  },
  {
    name: "montevideo",
    displayName: "Montevideo, Uruguay",
    difficulty: "hard",
    mode: "global",
    country: "Uruguay",
    points: [
      {
        label: "Plaza Independencia",
        lat: -34.9058,
        lng: -56.199
      },
      {
        label: "Pocitos / Rambla",
        lat: -34.9138,
        lng: -56.1441
      }
    ]
  },
  {
    name: "quito",
    displayName: "Quito, Ecuador",
    difficulty: "hard",
    mode: "global",
    country: "Ecuador",
    points: [
      {
        label: "Plaza Grande",
        lat: -0.2201,
        lng: -78.5123
      },
      {
        label: "Bas\xEDlica del Voto Nacional",
        lat: -0.2151,
        lng: -78.5063
      }
    ]
  },
  {
    name: "medellin",
    displayName: "Medell\xEDn, Colombia",
    difficulty: "hard",
    mode: "global",
    country: "Colombia",
    points: [
      {
        label: "Plaza Botero",
        lat: 6.2486,
        lng: -75.5658
      },
      {
        label: "Parque Explora / Jard\xEDn Bot\xE1nico",
        lat: 6.2716,
        lng: -75.5654
      }
    ]
  },
  {
    name: "guadalajara",
    displayName: "Guadalajara, Mexico",
    difficulty: "hard",
    mode: "global",
    country: "Mexico",
    points: [
      {
        label: "Guadalajara Cathedral",
        lat: 20.6767,
        lng: -103.3475
      },
      {
        label: "Chapultepec Avenue",
        lat: 20.6721,
        lng: -103.3765
      }
    ]
  },
  {
    name: "atlanta-global",
    displayName: "Atlanta, USA",
    difficulty: "hard",
    mode: "global",
    country: "United States",
    points: [
      {
        label: "Centennial Olympic Park",
        lat: 33.7603,
        lng: -84.3935
      },
      {
        label: "Piedmont Park",
        lat: 33.7879,
        lng: -84.3733
      },
      {
        label: "Hartsfield-Jackson Airport",
        lat: 33.6407,
        lng: -84.4277
      }
    ]
  },
  {
    name: "phoenix-global",
    displayName: "Phoenix, USA",
    difficulty: "hard",
    mode: "global",
    country: "United States",
    points: [
      {
        label: "Downtown Phoenix",
        lat: 33.4484,
        lng: -112.074
      },
      {
        label: "Camelback Mountain",
        lat: 33.5183,
        lng: -111.9647
      },
      {
        label: "Papago Park",
        lat: 33.4569,
        lng: -111.9459
      }
    ]
  },
  {
    name: "dallas-global",
    displayName: "Dallas, USA",
    difficulty: "hard",
    mode: "global",
    country: "United States",
    points: [
      {
        label: "Downtown Dallas",
        lat: 32.7894,
        lng: -96.8028
      },
      {
        label: "Dallas Arboretum",
        lat: 32.8218,
        lng: -96.7422
      },
      {
        label: "Bishop Arts District",
        lat: 32.7488,
        lng: -96.8281
      }
    ]
  },
  {
    name: "anchorage",
    displayName: "Anchorage",
    difficulty: "easy",
    mode: "us",
    points: [
      {
        label: "Downtown Anchorage",
        lat: 61.2181,
        lng: -149.9003
      },
      {
        label: "Point Woronzof / Cook Inlet",
        lat: 61.1926,
        lng: -149.9989
      },
      {
        label: "Lake Hood Seaplane Base",
        lat: 61.1795,
        lng: -149.9757
      }
    ]
  },
  {
    name: "honolulu",
    displayName: "Honolulu",
    difficulty: "easy",
    mode: "us",
    points: [
      {
        label: "Waikiki Beach",
        lat: 21.2793,
        lng: -157.8292
      },
      {
        label: "Diamond Head",
        lat: 21.262,
        lng: -157.8055
      },
      {
        label: "Downtown Honolulu / Aloha Tower",
        lat: 21.3069,
        lng: -157.865
      }
    ]
  },
  {
    name: "key-west-fl",
    displayName: "Key West, FL",
    difficulty: "easy",
    mode: "us",
    points: [
      {
        label: "Duval Street / Old Town",
        lat: 24.5586,
        lng: -81.7963
      },
      {
        label: "Southernmost Point",
        lat: 24.5465,
        lng: -81.7975
      },
      {
        label: "Key West International Airport",
        lat: 24.5561,
        lng: -81.7595
      }
    ]
  },
  {
    name: "jacksonville",
    displayName: "Jacksonville",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Downtown Jacksonville",
        lat: 30.3322,
        lng: -81.6557
      },
      {
        label: "Jacksonville Beach",
        lat: 30.2947,
        lng: -81.3931
      },
      {
        label: "Naval Air Station Jacksonville",
        lat: 30.2358,
        lng: -81.6804
      }
    ]
  },
  {
    name: "tucson",
    displayName: "Tucson",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Downtown Tucson",
        lat: 32.2217,
        lng: -110.9265
      },
      {
        label: "University of Arizona",
        lat: 32.2319,
        lng: -110.9501
      },
      {
        label: "Saguaro National Park (West)",
        lat: 32.2967,
        lng: -111.1622
      }
    ]
  },
  {
    name: "oakland",
    displayName: "Oakland",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Downtown Oakland",
        lat: 37.8044,
        lng: -122.2712
      },
      {
        label: "Port of Oakland",
        lat: 37.7955,
        lng: -122.3231
      },
      {
        label: "Lake Merritt",
        lat: 37.8058,
        lng: -122.2508
      }
    ]
  },
  {
    name: "palm-springs",
    displayName: "Palm Springs",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Downtown Palm Springs",
        lat: 33.8303,
        lng: -116.5453
      },
      {
        label: "Palm Springs Aerial Tramway",
        lat: 33.8305,
        lng: -116.6122
      },
      {
        label: "Indian Canyons",
        lat: 33.7767,
        lng: -116.5453
      }
    ]
  },
  {
    name: "long-beach",
    displayName: "Long Beach",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Downtown Long Beach",
        lat: 33.7701,
        lng: -118.1937
      },
      {
        label: "Port of Long Beach",
        lat: 33.7542,
        lng: -118.2165
      },
      {
        label: "Long Beach Airport",
        lat: 33.8177,
        lng: -118.1516
      }
    ]
  },
  {
    name: "sedona",
    displayName: "Sedona",
    difficulty: "medium",
    mode: "us",
    points: [
      {
        label: "Uptown Sedona",
        lat: 34.8697,
        lng: -111.761
      },
      {
        label: "Bell Rock",
        lat: 34.7987,
        lng: -111.7648
      },
      {
        label: "Chapel of the Holy Cross",
        lat: 34.8278,
        lng: -111.769
      }
    ]
  },
  {
    name: "asheville",
    displayName: "Asheville",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Downtown Asheville",
        lat: 35.5951,
        lng: -82.5515
      },
      {
        label: "Biltmore Estate",
        lat: 35.5407,
        lng: -82.5514
      },
      {
        label: "Asheville Regional Airport",
        lat: 35.4362,
        lng: -82.5418
      }
    ]
  },
  {
    name: "columbus",
    displayName: "Columbus",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Downtown Columbus",
        lat: 39.9612,
        lng: -82.9988
      },
      {
        label: "Ohio State University",
        lat: 40.0067,
        lng: -83.0305
      },
      {
        label: "John Glenn Columbus International Airport",
        lat: 39.998,
        lng: -82.8919
      }
    ]
  },
  {
    name: "fresno",
    displayName: "Fresno",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Downtown Fresno",
        lat: 36.7378,
        lng: -119.7871
      },
      {
        label: "Fresno State",
        lat: 36.8135,
        lng: -119.7462
      },
      {
        label: "Woodward Park",
        lat: 36.8397,
        lng: -119.7639
      }
    ]
  },
  {
    name: "wichita",
    displayName: "Wichita",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Downtown Wichita",
        lat: 37.6872,
        lng: -97.3301
      },
      {
        label: "Wichita State University",
        lat: 37.7189,
        lng: -97.2913
      },
      {
        label: "Arkansas River / Century II",
        lat: 37.6836,
        lng: -97.3395
      }
    ]
  },
  {
    name: "provincetown",
    displayName: "Provincetown",
    difficulty: "hard",
    mode: "us",
    points: [
      {
        label: "Provincetown Harbor",
        lat: 42.0526,
        lng: -70.1786
      },
      {
        label: "Pilgrim Monument",
        lat: 42.05,
        lng: -70.1837
      },
      {
        label: "Race Point",
        lat: 42.0645,
        lng: -70.2478
      }
    ]
  }
];

// src/utils/roundBuilding.ts
function shuffle(array, rng = Math.random) {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
function resolveRoundCities(cities, rng = Math.random) {
  return cities.map((c) => {
    const point = c.points[Math.floor(rng() * c.points.length)];
    return {
      name: c.name,
      displayName: c.displayName,
      difficulty: c.difficulty,
      mode: c.mode,
      country: c.country,
      lat: point.lat,
      lng: point.lng,
      // Islands carry per-round zoom bounds + hints; undefined for cities.
      startZoom: c.startZoom,
      endZoom: c.endZoom,
      hints: c.hints
    };
  });
}

// src/utils/seededRandom.ts
function hashStringToSeed(str) {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return function() {
    a |= 0;
    a = a + 1831565813 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// src/utils/easternDate.ts
var EASTERN_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});
function getEasternDateKey(date = /* @__PURE__ */ new Date()) {
  const parts = EASTERN_DATE_FORMATTER.formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
var MIDNIGHT_GRACE_MS = 15 * 6e4;
function acceptedDailyDateKeys(now = Date.now()) {
  return [
    getEasternDateKey(new Date(now)),
    getEasternDateKey(new Date(now - MIDNIGHT_GRACE_MS))
  ];
}
function parseDateKey(dateKey) {
  const [y, m, d] = dateKey.split("-").map(Number);
  return { y, m, d };
}
function formatDateKey(utcMs) {
  const d = new Date(utcMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function previousDateKey(dateKey) {
  const { y, m, d } = parseDateKey(dateKey);
  return formatDateKey(Date.UTC(y, m - 1, d) - 24 * 60 * 60 * 1e3);
}
function daysBetween(dateKeyA, dateKeyB) {
  const a = parseDateKey(dateKeyA);
  const b = parseDateKey(dateKeyB);
  const msPerDay = 24 * 60 * 60 * 1e3;
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / msPerDay);
}

// src/utils/difficultyConfig.ts
var DIFFICULTY_SCORE_MULTIPLIER = {
  easy: 1,
  medium: 2,
  hard: 3,
  extreme: 4
};

// src/utils/scoring.ts
var ROUND_DURATION = 30;
function calculateScore(elapsedSeconds) {
  return Math.max(0, Math.round((1e3 - elapsedSeconds * 30) / 10) * 10);
}
var WRONG_GUESS_PENALTY_SECONDS = 10 / 3;
function scoreRound(elapsedSeconds, difficulty, wrongGuesses = 0) {
  if (!Number.isFinite(elapsedSeconds)) return 0;
  const wrong = Math.max(0, Math.floor(wrongGuesses) || 0);
  const clamped = Math.min(Math.max(elapsedSeconds, 0), ROUND_DURATION);
  const scoreClock = clamped + wrong * WRONG_GUESS_PENALTY_SECONDS;
  if (clamped >= ROUND_DURATION || scoreClock >= ROUND_DURATION) return 0;
  return calculateScore(scoreClock) * DIFFICULTY_SCORE_MULTIPLIER[difficulty];
}

// src/utils/dailyChallenge.ts
var DAILY_CHALLENGE_EPOCH_DATE_KEY = "2026-07-06";
var GLOBAL_TWIN_SUFFIX = "-global";
function canonicalCityKey(slug) {
  return slug.endsWith(GLOBAL_TWIN_SUFFIX) ? slug.slice(0, -GLOBAL_TWIN_SUFFIX.length) : slug;
}
function dedupeCitiesByCanonicalKey(cities) {
  const seen = /* @__PURE__ */ new Set();
  const result = [];
  for (const city of cities) {
    const key = canonicalCityKey(city.name);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(city);
  }
  return result;
}
var TIERS = [
  { difficulty: "easy", count: 2 },
  { difficulty: "medium", count: 2 },
  { difficulty: "hard", count: 1 }
];
var US_PROBABILITY = 0.3;
var LOOKBACK_DAYS = 7;
function pickTierCities(deduped, dateKey, excluded) {
  const rng = mulberry32(hashStringToSeed(dateKey));
  const picked = [];
  for (const { difficulty, count } of TIERS) {
    const usPool = shuffle(withoutStarvingPool(deduped.filter((c) => c.difficulty === difficulty && c.mode === "us"), excluded, count), rng);
    const globalPool = shuffle(withoutStarvingPool(deduped.filter((c) => c.difficulty === difficulty && c.mode === "global"), excluded, count), rng);
    let usIndex = 0;
    let globalIndex = 0;
    for (let i = 0; i < count; i++) {
      const wantsUs = rng() < US_PROBABILITY;
      picked.push(wantsUs ? usPool[usIndex++] : globalPool[globalIndex++]);
    }
  }
  return { picked, rng };
}
function withoutStarvingPool(pool, excluded, minNeeded) {
  if (excluded.size === 0) return pool;
  const filtered = pool.filter((c) => !excluded.has(canonicalCityKey(c.name)));
  return filtered.length >= minNeeded ? filtered : pool;
}
var dailyKeysCaches = /* @__PURE__ */ new WeakMap();
function getDailyKeysCache(source) {
  let cache = dailyKeysCaches.get(source);
  if (!cache) {
    cache = /* @__PURE__ */ new Map();
    dailyKeysCaches.set(source, cache);
  }
  return cache;
}
function getExcludedKeys(dailyKeysCache, dateKey) {
  const excluded = /* @__PURE__ */ new Set();
  let cursor = dateKey;
  for (let i = 0; i < LOOKBACK_DAYS; i++) {
    cursor = previousDateKey(cursor);
    const keys = dailyKeysCache.get(cursor);
    if (!keys) break;
    for (const key of keys) excluded.add(key);
  }
  return excluded;
}
function ensureDailyKeysCached(dailyKeysCache, deduped, upToDateKey) {
  const missing = [];
  for (let d = upToDateKey; daysBetween(DAILY_CHALLENGE_EPOCH_DATE_KEY, d) >= 0 && !dailyKeysCache.has(d); d = previousDateKey(d)) {
    missing.push(d);
  }
  for (const d of missing.reverse()) {
    const { picked } = pickTierCities(deduped, d, getExcludedKeys(dailyKeysCache, d));
    dailyKeysCache.set(d, new Set(picked.map((c) => canonicalCityKey(c.name))));
  }
}
function buildDailyChallengeCities(allCities2, dateKey) {
  const deduped = dedupeCitiesByCanonicalKey(allCities2);
  const dailyKeysCache = getDailyKeysCache(allCities2);
  ensureDailyKeysCached(dailyKeysCache, deduped, previousDateKey(dateKey));
  const { picked, rng } = pickTierCities(deduped, dateKey, getExcludedKeys(dailyKeysCache, dateKey));
  const ordered = shuffle(picked, rng);
  return resolveRoundCities(ordered, rng);
}

// functions-src/submit-daily.ts
var allCities = Cities_v2_default;
var SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
var SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY;
var UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
    console.error("submit-daily: missing SUPABASE_URL or SUPABASE_SECRET_KEY");
    return res.status(500).json({ error: "Server not configured" });
  }
  const body = req.body;
  const dateKey = body?.dateKey;
  const rounds = body?.rounds;
  if (!dateKey || !acceptedDailyDateKeys().includes(dateKey)) {
    return res.status(400).json({ error: "Submission must be for the current daily date" });
  }
  if (!Array.isArray(rounds)) {
    return res.status(400).json({ error: "rounds must be an array" });
  }
  const cities = buildDailyChallengeCities(allCities, dateKey);
  if (rounds.length !== cities.length) {
    return res.status(400).json({ error: `Expected ${cities.length} rounds` });
  }
  const authHeader = req.headers.authorization ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  const guestId = typeof body?.guestId === "string" && UUID_RE.test(body.guestId) ? body.guestId : null;
  if (!token && !guestId) {
    return res.status(401).json({ error: "Missing bearer token" });
  }
  const admin = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  let userId = null;
  if (token) {
    const { data: userData, error: userError } = await admin.auth.getUser(token);
    if (userError || !userData.user) {
      return res.status(401).json({ error: "Invalid session" });
    }
    userId = userData.user.id;
  }
  if (rounds.every((r) => typeof r?.cityName === "string")) {
    const mismatch = cities.findIndex((c, i) => rounds[i].cityName !== c.name);
    if (mismatch !== -1) {
      console.warn("submit-daily: stale client, city mismatch", { dateKey, round: mismatch });
      return res.status(409).json({ error: "stale_client" });
    }
  }
  const verifiedRounds = cities.map((city, i) => {
    const raw = rounds[i]?.elapsedSeconds;
    const elapsed = typeof raw === "number" && Number.isFinite(raw) ? Math.min(Math.max(raw, 0), ROUND_DURATION) : ROUND_DURATION;
    const rawWrong = rounds[i]?.wrongGuesses;
    const wrongGuesses = typeof rawWrong === "number" && Number.isFinite(rawWrong) && rawWrong > 0 ? Math.floor(rawWrong) : 0;
    const score = scoreRound(elapsed, city.difficulty, wrongGuesses);
    return { difficulty: city.difficulty, elapsedSeconds: elapsed, wrongGuesses, score };
  });
  const totalScore = verifiedRounds.reduce((sum, r) => sum + r.score, 0);
  if (!userId) {
    const { error: error2 } = await admin.rpc("submit_guest_daily_run", {
      p_guest_id: guestId,
      p_date_key: dateKey,
      p_total_score: totalScore,
      p_rounds: verifiedRounds
    });
    if (error2) {
      console.error("submit-daily: submit_guest_daily_run failed", error2);
      return res.status(500).json({ error: "Failed to record submission" });
    }
    return res.status(200).json({ totalScore, rounds: verifiedRounds, currentStreak: 0, bestStreak: 0 });
  }
  const rawPrior = body?.priorStreak;
  const priorStreak = typeof rawPrior === "number" && Number.isInteger(rawPrior) && rawPrior > 0 ? Math.min(rawPrior, daysBetween(DAILY_CHALLENGE_EPOCH_DATE_KEY, dateKey)) : 0;
  const run = {
    p_user_id: userId,
    p_date_key: dateKey,
    p_total_score: totalScore,
    p_rounds: verifiedRounds
  };
  let { data, error } = await admin.rpc(
    "submit_daily_run",
    priorStreak > 0 ? { ...run, p_prior_streak: priorStreak } : run
  );
  if (priorStreak > 0 && error?.code === "PGRST202") {
    console.error("submit-daily: submit_daily_run does not accept p_prior_streak", error);
    const { data: profile, error: profileError } = await admin.from("profiles").select("last_daily_date_key").eq("id", userId).maybeSingle();
    if (profileError || !profile?.last_daily_date_key) {
      return res.status(503).json({ error: "migration_pending" });
    }
    ;
    ({ data, error } = await admin.rpc("submit_daily_run", run));
  }
  if (error) {
    console.error("submit-daily: submit_daily_run failed", error);
    return res.status(500).json({ error: "Failed to record submission" });
  }
  if (guestId) {
    const { error: guestError } = await admin.from("guest_daily_results").delete().eq("guest_id", guestId).eq("date_key", dateKey);
    if (guestError) console.error("submit-daily: could not remove the guest row", guestError);
  }
  const streak = Array.isArray(data) ? data[0] : data;
  return res.status(200).json({
    totalScore,
    rounds: verifiedRounds,
    currentStreak: streak?.current_streak ?? 0,
    bestStreak: streak?.best_streak ?? 0
  });
}
export {
  handler as default
};
