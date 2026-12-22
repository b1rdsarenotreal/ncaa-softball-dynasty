// Rough geography for scheduling, read from a team's city ("Austin, Texas",
// "Durham, N.C.", "Durham, NC"): the city itself when it's in the table below,
// otherwise the center of its state. Good enough to tell regional trips from
// long ones.

// [lat, lng], with the full name, AP abbreviation and postal code.
const STATES = [
  ['Alabama', 'Ala.', 'AL', 32.8, -86.8], ['Alaska', 'Alaska', 'AK', 61.4, -152.3], ['Arizona', 'Ariz.', 'AZ', 34.2, -111.7],
  ['Arkansas', 'Ark.', 'AR', 34.9, -92.4], ['California', 'Calif.', 'CA', 36.8, -119.4], ['Colorado', 'Colo.', 'CO', 39.0, -105.5],
  ['Connecticut', 'Conn.', 'CT', 41.6, -72.7], ['Delaware', 'Del.', 'DE', 39.0, -75.5], ['District of Columbia', 'D.C.', 'DC', 38.9, -77.0],
  ['Florida', 'Fla.', 'FL', 28.6, -82.4], ['Georgia', 'Ga.', 'GA', 32.7, -83.4], ['Hawaii', 'Hawaii', 'HI', 20.8, -156.3],
  ['Idaho', 'Idaho', 'ID', 44.4, -114.6], ['Illinois', 'Ill.', 'IL', 40.0, -89.2], ['Indiana', 'Ind.', 'IN', 39.9, -86.3],
  ['Iowa', 'Iowa', 'IA', 42.1, -93.5], ['Kansas', 'Kan.', 'KS', 38.5, -98.4], ['Kentucky', 'Ky.', 'KY', 37.5, -85.3],
  ['Louisiana', 'La.', 'LA', 31.1, -92.0], ['Maine', 'Maine', 'ME', 45.4, -69.2], ['Maryland', 'Md.', 'MD', 39.0, -76.8],
  ['Massachusetts', 'Mass.', 'MA', 42.3, -71.8], ['Michigan', 'Mich.', 'MI', 43.3, -84.5], ['Minnesota', 'Minn.', 'MN', 45.7, -93.9],
  ['Mississippi', 'Miss.', 'MS', 32.7, -89.7], ['Missouri', 'Mo.', 'MO', 38.5, -92.5], ['Montana', 'Mont.', 'MT', 46.9, -110.4],
  ['Nebraska', 'Neb.', 'NE', 41.5, -99.8], ['Nevada', 'Nev.', 'NV', 39.3, -116.6], ['New Hampshire', 'N.H.', 'NH', 43.7, -71.6],
  ['New Jersey', 'N.J.', 'NJ', 40.2, -74.7], ['New Mexico', 'N.M.', 'NM', 34.4, -106.1], ['New York', 'N.Y.', 'NY', 42.9, -75.5],
  ['North Carolina', 'N.C.', 'NC', 35.6, -79.4], ['North Dakota', 'N.D.', 'ND', 47.5, -100.5], ['Ohio', 'Ohio', 'OH', 40.3, -82.8],
  ['Oklahoma', 'Okla.', 'OK', 35.6, -97.5], ['Oregon', 'Ore.', 'OR', 44.0, -120.6], ['Pennsylvania', 'Pa.', 'PA', 40.9, -77.8],
  ['Rhode Island', 'R.I.', 'RI', 41.7, -71.5], ['South Carolina', 'S.C.', 'SC', 33.9, -80.9], ['South Dakota', 'S.D.', 'SD', 44.4, -100.2],
  ['Tennessee', 'Tenn.', 'TN', 35.9, -86.4], ['Texas', 'Texas', 'TX', 31.5, -98.5], ['Utah', 'Utah', 'UT', 39.3, -111.7],
  ['Vermont', 'Vt.', 'VT', 44.1, -72.7], ['Virginia', 'Va.', 'VA', 37.5, -78.9], ['Washington', 'Wash.', 'WA', 47.4, -120.5],
  ['West Virginia', 'W.Va.', 'WV', 38.6, -80.6], ['Wisconsin', 'Wis.', 'WI', 44.6, -89.9], ['Wyoming', 'Wyo.', 'WY', 43.0, -107.6],
];
const norm = x => String(x || '').toLowerCase().replace(/[.\s]/g, '');
const BY_NAME = new Map(), CODE = new Map();
for (const [full, ap, code, lat, lng] of STATES) for (const k of [full, ap, code]) { BY_NAME.set(norm(k), [lat, lng]); CODE.set(norm(k), code); }
// Home cities, so distances inside a big state (Arcata to San Diego) are real.
// [city, state code, lat, lng]; other cities fall back to their state's center.
const CITIES = [
  ['Ann Arbor', 'MI', 42.28, -83.74], ['Auburn', 'AL', 32.61, -85.48], ['Austin', 'TX', 30.27, -97.74], ['Baton Rouge', 'LA', 30.45, -91.19],
  ['Bemidji', 'MN', 47.47, -94.88], ['Bloomington', 'IN', 39.17, -86.53], ['Boston', 'MA', 42.36, -71.06], ['Bowling Green', 'OH', 41.37, -83.65],
  ['Champaign', 'IL', 40.12, -88.24], ['Clemson', 'SC', 34.68, -82.84], ['College Station', 'TX', 30.63, -96.33], ['Columbia', 'MO', 38.95, -92.33],
  ['Columbus', 'OH', 39.96, -83.00], ['Conway', 'SC', 33.84, -79.05], ['Corvallis', 'OR', 44.56, -123.26], ['Davis', 'CA', 38.54, -121.74],
  ['DeKalb', 'IL', 41.93, -88.75], ['Detroit', 'MI', 42.33, -83.05], ['East Lansing', 'MI', 42.74, -84.48], ['Fargo', 'ND', 46.88, -96.79],
  ['Fullerton', 'CA', 33.87, -117.92], ['Gainesville', 'FL', 29.65, -82.32], ['Greeley', 'CO', 40.42, -104.71], ['Green Bay', 'WI', 44.52, -88.02],
  ['Harrisonburg', 'VA', 38.45, -78.87], ['Honolulu', 'HI', 21.31, -157.86], ['Houston', 'TX', 29.76, -95.37], ['Iowa City', 'IA', 41.66, -91.53],
  ['Kalamazoo', 'MI', 42.29, -85.59], ['Kansas City', 'MO', 39.10, -94.58], ['Kent', 'OH', 41.15, -81.36], ['Knoxville', 'TN', 35.96, -83.92],
  ['Lafayette', 'LA', 30.22, -92.02], ['Lincoln', 'NE', 40.81, -96.70], ['Logan', 'UT', 41.74, -111.83], ['Long Beach', 'CA', 33.77, -118.19],
  ['Los Angeles', 'CA', 34.05, -118.24], ['Louisville', 'KY', 38.25, -85.76], ['Lubbock', 'TX', 33.58, -101.85], ['Madison', 'WI', 43.07, -89.40],
  ['Mankato', 'MN', 44.16, -94.00], ['Milwaukee', 'WI', 43.04, -87.91], ['Minneapolis', 'MN', 44.98, -93.27], ['Missoula', 'MT', 46.87, -113.99],
  ['Mobile', 'AL', 30.69, -88.04], ['Moon Township', 'PA', 40.52, -80.21], ['Mount Pleasant', 'MI', 43.60, -84.77], ['Nashville', 'TN', 36.16, -86.78],
  ['Norman', 'OK', 35.22, -97.44], ['Orlando', 'FL', 28.54, -81.38], ['Oxford', 'MS', 34.37, -89.52], ['Raleigh', 'NC', 35.78, -78.64],
  ['Rochester', 'MI', 42.68, -83.13], ['Salt Lake City', 'UT', 40.76, -111.89], ['San Marcos', 'TX', 29.88, -97.94], ['Santa Barbara', 'CA', 34.42, -119.70],
  ['Seattle', 'WA', 47.61, -122.33], ['St. Cloud', 'MN', 45.56, -94.16], ['St. Louis', 'MO', 38.63, -90.20], ['St. Paul', 'MN', 44.95, -93.09],
  ['Stanford', 'CA', 37.43, -122.17], ['Starkville', 'MS', 33.45, -88.82], ['Stillwater', 'OK', 36.12, -97.06], ['Tempe', 'AZ', 33.43, -111.94],
  ['Terre Haute', 'IN', 39.47, -87.41], ['Tucson', 'AZ', 32.22, -110.97], ['West Haven', 'CT', 41.27, -72.95], ['Whitewater', 'WI', 42.83, -88.73],
  ['Atlanta', 'GA', 33.75, -84.39], ['Durham', 'NC', 35.99, -78.90], ['Claremore', 'OK', 36.31, -95.62], ['Akron', 'OH', 41.08, -81.52],
  ['Oklahoma City', 'OK', 35.47, -97.52], ['Berkeley', 'CA', 37.87, -122.27], ['Eugene', 'OR', 44.05, -123.09], ['Fresno', 'CA', 36.74, -119.79],
  ['Phoenix', 'AZ', 33.45, -112.07], ['Reno', 'NV', 39.53, -119.81], ['Hillsboro', 'OR', 45.52, -122.99], ['Portland', 'OR', 45.52, -122.68],
  ['Sacramento', 'CA', 38.58, -121.49], ['San Diego', 'CA', 32.72, -117.16], ['San Jose', 'CA', 37.34, -121.89], ['Las Vegas', 'NV', 36.17, -115.14],
  ['Bakersfield', 'CA', 35.37, -119.02], ['Riverside', 'CA', 33.95, -117.40], ['San Luis Obispo', 'CA', 35.28, -120.66], ['Northridge', 'CA', 34.23, -118.54],
  ['Stockton', 'CA', 37.96, -121.29], ['Santa Clara', 'CA', 37.35, -121.96], ['La Jolla', 'CA', 32.84, -117.27], ['Arcata', 'CA', 40.87, -124.08],
  ['Carson', 'CA', 33.83, -118.28], ['Hayward', 'CA', 37.67, -122.08], ['Seaside', 'CA', 36.61, -121.85], ['San Bernardino', 'CA', 34.11, -117.29],
  ['San Marcos', 'CA', 33.14, -117.17], ['Chico', 'CA', 39.73, -121.84], ['San Francisco', 'CA', 37.77, -122.42], ['Turlock', 'CA', 37.49, -120.85],
  ['Ellensburg', 'WA', 46.99, -120.55], ['Monmouth', 'OR', 44.85, -123.23], ['Bellingham', 'WA', 48.75, -122.48], ['Azusa', 'CA', 34.13, -117.91],
  ['La Mirada', 'CA', 33.92, -118.01], ['Irvine', 'CA', 33.68, -117.83], ['San Rafael', 'CA', 37.97, -122.53], ['Lincoln', 'CA', 38.89, -121.29],
  ['Atherton', 'CA', 37.46, -122.20], ['Costa Mesa', 'CA', 33.64, -117.92], ['Moraga', 'CA', 37.83, -122.13], ['Hilo', 'HI', 19.72, -155.09],
  ['Lacey', 'WA', 47.03, -122.82], ['Kaneohe', 'HI', 21.40, -157.80],
  // NCAA Softball home cities (tools/build_geo.py)
  ['Abilene', 'TX', 32.47, -99.72], ['Tuscaloosa', 'AL', 33.20, -87.56], ['Huntsville', 'AL', 34.73, -86.57], ['Montgomery', 'AL', 32.37, -86.31],
  ['Lorman', 'MS', 31.84, -91.10], ['Boone', 'NC', 36.21, -81.67], ['Fayetteville', 'AR', 36.05, -94.15], ['Pine Bluff', 'AR', 34.22, -92.00],
  ['West Point', 'NY', 41.39, -73.97], ['Clarksville', 'TN', 36.52, -87.35], ['Provo', 'UT', 40.23, -111.68], ['Muncie', 'IN', 40.17, -85.38],
  ['Waco', 'TX', 31.55, -97.14], ['Daytona Beach', 'FL', 29.20, -81.04], ['Vestal', 'NY', 42.08, -76.01], ['Boise', 'ID', 43.61, -116.20],
  ['Brighton', 'MA', 42.35, -71.16], ['Peoria', 'IL', 40.69, -89.60], ['Providence', 'RI', 41.83, -71.41], ['Smithfield', 'RI', 41.90, -71.52],
  ['Lewisburg', 'PA', 40.97, -76.91], ['BUFFALO', 'NY', 42.90, -78.88], ['Indianapolis', 'IN', 39.94, -86.14], ['Saratoga', 'CA', 37.27, -122.02],
  ['Buies Creek', 'NC', 35.41, -78.74], ['Conway', 'AR', 35.08, -92.42], ['New Britain', 'CT', 41.66, -72.78], ['Mt. Pleasant', 'SC', 32.82, -79.85],
  ['Charleston', 'SC', 32.96, -79.87], ['Charlotte', 'NC', 35.23, -80.84], ['Chattanooga', 'TN', 35.05, -85.31], ['Cleveland', 'OH', 41.49, -81.68],
  ['Hamilton', 'NY', 42.82, -75.54], ['Fort Collins', 'CO', 40.58, -105.10], ['New York', 'NY', 40.75, -74.00], ['Baltimore', 'MD', 39.17, -76.65],
  ['Ithaca', 'NY', 42.45, -76.49], ['Omaha', 'NE', 41.26, -95.94], ['Hanover', 'NH', 43.70, -72.28], ['Dayton', 'OH', 39.77, -84.10],
  ['Chicago', 'IL', 41.89, -87.62], ['Newark', 'DE', 39.63, -75.70], ['Dover', 'DE', 39.16, -75.54], ['Des Moines', 'IA', 41.60, -93.61],
  ['Philadelphia', 'PA', 39.86, -75.28], ['Johnson City', 'TN', 36.33, -82.34], ['Greenville', 'NC', 35.66, -77.40], ['Commerce', 'TX', 33.25, -95.91],
  ['Charleston', 'IL', 39.49, -88.18], ['Richmond', 'KY', 37.75, -84.30], ['Elon', 'NC', 36.15, -79.50], ['Evansville', 'IN', 37.97, -87.57],
  ['Hackensack', 'NJ', 40.89, -74.05], ['Fort Myers', 'FL', 26.62, -81.87], ['Miami', 'FL', 25.78, -80.20], ['Fairfield', 'CT', 41.16, -73.27],
  ['Tallahassee', 'FL', 30.43, -84.26], ['Boca Raton', 'FL', 26.36, -80.08], ['Bronx', 'NY', 40.82, -73.92], ['Greenville', 'SC', 34.85, -82.41],
  ['Boiling Springs', 'NC', 35.25, -81.67], ['Fairfax', 'VA', 38.86, -77.26], ['Washington', 'DC', 38.91, -77.02], ['Athens', 'GA', 33.98, -83.36],
  ['Statesboro', 'GA', 32.44, -81.77], ['Grambling', 'LA', 32.52, -92.72], ['Hampton', 'VA', 37.01, -76.41], ['West Hartford', 'CT', 41.76, -72.75],
  ['Cambridge', 'MA', 42.38, -71.13], ['Hempstead', 'NY', 40.71, -73.60], ['Worcester', 'MA', 42.26, -71.80], ['Pocatello', 'ID', 42.89, -112.44],
  ['Urbana', 'IL', 40.11, -88.20], ['Normal', 'IL', 40.51, -88.99], ['San Antonio', 'TX', 29.47, -98.53], ['New Rochelle', 'NY', 40.92, -73.79],
  ['Ames', 'IA', 42.03, -93.64], ['Jackson', 'MS', 32.29, -90.19], ['Jacksonville', 'FL', 30.32, -81.42], ['Jacksonville', 'AL', 33.83, -85.78],
  ['Lawrence', 'KS', 38.96, -95.24], ['Kennesaw', 'GA', 34.03, -84.60], ['Lexington', 'KY', 38.02, -84.49], ['Brookville', 'NY', 40.86, -73.63],
  ['Easton', 'PA', 40.75, -75.25], ['Beaumont', 'TX', 30.07, -94.10], ['Syracuse', 'NY', 43.05, -76.15], ['Bethlehem', 'PA', 40.63, -75.40],
  ['Lynchburg', 'VA', 37.39, -79.17], ['St. Charles', 'MO', 38.80, -90.51], ['Farmville', 'VA', 37.30, -78.41], ['Ruston', 'LA', 32.53, -92.64],
  ['Orono', 'ME', 44.88, -68.67], ['Riverdale', 'NY', 40.82, -73.92], ['Poughkeepsie', 'NY', 41.70, -73.92], ['Huntington', 'WV', 38.41, -82.44],
  ['College Park', 'MD', 39.00, -76.93], ['Princess Anne', 'MD', 38.19, -75.71], ['Lake Charles', 'LA', 30.23, -93.19], ['Memphis', 'TN', 35.03, -89.93],
  ['Macon', 'GA', 32.84, -83.60], ['Erie', 'PA', 42.13, -80.09], ['North Andover', 'MA', 42.68, -71.11], ['Oxford', 'OH', 39.50, -84.74],
  ['Murfreesboro', 'TN', 35.79, -86.36], ['Itta Bena', 'MS', 33.48, -90.34], ['Springfield', 'MO', 37.22, -93.30], ['West Long Branch', 'NJ', 40.29, -74.02],
  ['Morehead', 'KY', 38.20, -83.44], ['Emmitsburg', 'MD', 39.69, -77.34], ['Murray', 'KY', 36.61, -88.30], ['Greensboro', 'NC', 36.07, -79.79],
  ['Cary', 'NC', 35.76, -78.78], ['Albuquerque', 'NM', 35.09, -106.64], ['Las Cruces', 'NM', 32.32, -106.75], ['Lewiston', 'NY', 43.17, -79.02],
  ['Thibodaux', 'LA', 29.80, -90.81], ['Norfolk', 'VA', 36.85, -76.29], ['Florence', 'AL', 34.83, -87.66], ['Chapel Hill', 'NC', 35.92, -79.04],
  ['Grand Forks', 'ND', 47.90, -97.04], ['Denton', 'TX', 33.23, -97.13], ['Cedar Falls', 'IA', 42.52, -92.45], ['Highland Heights', 'KY', 39.08, -84.49],
  ['Evanston', 'IL', 42.05, -87.69], ['Natchitoches', 'LA', 31.76, -93.09], ['Notre Dame', 'IN', 41.70, -86.24], ['Athens', 'OH', 39.32, -82.10],
  ['University Park', 'PA', 40.80, -77.86], ['Pittsburgh', 'PA', 40.47, -79.95], ['Prairie View', 'TX', 30.09, -95.99], ['Clinton', 'SC', 34.47, -81.88],
  ['Princeton', 'NJ', 40.37, -74.64], ['West Lafayette', 'IN', 40.44, -86.92], ['Fort Wayne', 'IN', 41.07, -85.14], ['Hamden', 'CT', 41.36, -72.94],
  ['Radford', 'VA', 37.14, -80.57], ['Kingston', 'RI', 41.48, -71.53], ['Lawrenceville', 'NJ', 40.37, -74.64], ['Piscataway', 'NJ', 40.55, -74.46],
  ['Edwardsville', 'IL', 38.80, -89.96], ['Loretto', 'PA', 40.51, -78.63], ['Merion Station', 'PA', 40.00, -75.25], ['Jersey City', 'NJ', 40.72, -74.04],
  ['Huntsville', 'TX', 30.79, -95.53], ['Birmingham', 'AL', 33.52, -86.80], ['South Orange', 'NJ', 40.75, -74.26], ['Loudonville', 'NY', 42.65, -73.76],
  ['Columbia', 'SC', 34.07, -81.18], ['Orangeburg', 'SC', 33.50, -80.86], ['Vermillion', 'SD', 42.80, -96.93], ['Brookings', 'SD', 44.31, -96.79],
  ['Tampa', 'FL', 28.09, -82.46], ['Cape Girardeau', 'MO', 37.32, -89.55], ['Hammond', 'LA', 30.52, -90.49], ['Carbondale', 'IL', 37.72, -89.22],
  ['Hattiesburg', 'MS', 31.31, -89.31], ['Cedar City', 'UT', 37.69, -113.07], ['St. Bonaventure', 'NY', 42.09, -78.48], ['Queens', 'NY', 40.69, -73.81],
  ['Nacogdoches', 'TX', 31.62, -94.65], ['DeLand', 'FL', 29.03, -81.33], ['Easton', 'MA', 42.02, -71.13], ['Stony Brook', 'NY', 40.90, -73.13],
  ['Stephenville', 'TX', 32.22, -98.22], ['Cookeville', 'TN', 36.17, -85.50], ['Corpus Christi', 'TX', 27.79, -97.40], ['Toledo', 'OH', 41.64, -83.54],
  ['Towson', 'MD', 39.40, -76.60], ['Troy', 'AL', 31.76, -86.00], ['Tulsa', 'OK', 36.06, -96.06], ['Albany', 'NY', 42.65, -73.76],
  ['Storrs', 'CT', 41.71, -72.21], ['MONROE', 'LA', 32.53, -92.11], ['Amherst', 'MA', 42.38, -72.52], ['Lowell', 'MA', 42.66, -71.31],
  ['Wilmington', 'NC', 34.23, -77.94], ['Spartanburg', 'SC', 34.94, -81.97], ['Arlington', 'TX', 32.63, -97.15], ['Martin', 'TN', 36.34, -88.86],
  ['El Paso', 'TX', 31.76, -106.48], ['St. George', 'UT', 37.11, -113.60], ['Orem', 'UT', 40.31, -111.70], ['Valparaiso', 'IN', 41.48, -87.08],
  ['Villanova', 'PA', 40.04, -75.35], ['Charlottesville', 'VA', 38.05, -78.49], ['Blacksburg', 'VA', 37.23, -80.43], ['Staten Island', 'NY', 40.63, -74.09],
  ['Ogden', 'UT', 41.24, -112.01], ['Carrollton', 'GA', 33.58, -85.08], ['Cullowhee', 'NC', 35.24, -83.15], ['Macomb', 'IL', 40.46, -90.68],
  ['Bowling Green', 'KY', 37.01, -86.46], ['Wichita', 'KS', 37.69, -97.34], ['Rock Hill', 'SC', 34.92, -81.01], ['New Haven', 'CT', 41.31, -72.93],
  ['Youngstown', 'OH', 41.10, -80.65],
];
const BY_CITY = new Map(CITIES.map(([c, st, lat, lng]) => [`${norm(c)}|${st}`, [lat, lng]]));

// [lat, lng] for a city like "Austin, Texas", or null if the state isn't recognized.
export function cityPoint(city) {
  if (!city || !city.includes(',')) return null;
  const st = norm(city.split(',').pop()), name = norm(city.slice(0, city.lastIndexOf(',')));
  return BY_CITY.get(`${name}|${CODE.get(st)}`) || BY_NAME.get(st) || null;
}

// Great-circle distance in miles.
export function miles(p, q) {
  if (!p || !q) return null;
  const rad = d => (d * Math.PI) / 180;
  const a = Math.sin(rad(q[0] - p[0]) / 2) ** 2 + Math.cos(rad(p[0])) * Math.cos(rad(q[0])) * Math.sin(rad(q[1] - p[1]) / 2) ** 2;
  return 3959 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}
