# TransitGo offline static schedule demonstration

This is a dated excerpt of the statewide TGSRTC GTFS archive already used by TransitGo. It contains no vehicle positions, GPS history, provider predictions, actual passenger arrival observations or personal information.

Contains data provided by TGSRTC. Source: reclaim.city, https://github.com/reclaimchennai/tgsrtc . OpenStreetMap contributors are credited for source geometry. TransitGo is independent and is not an official TGSRTC service.

The Reclaim source repository identifies its database licence as the Open Database License 1.0 (ODbL): https://opendatacommons.org/licenses/odbl/1-0/ . This excerpt and its derived static itinerary database are made available under ODbL 1.0. No additional restriction is placed on exercising that licence. The complete machine-readable excerpt and derived static itineraries are `schedule.json` beside this notice; the source ZIP supplied with this application includes them. `tools/export_native_demo.py` documents extraction from the original archive, whose SHA-256 is retained in the JSON provenance.

Service date: 26 November 2026, Asia/Kolkata. Coverage: one route/trip, first nine ordered calls; 36 forward direct stop pairs. Published times are not independently observed arrivals, proof of operation or a current timetable. No reverse, transfer, walking, fare or live GPS data is invented. The bus stop named “Nagole Metro Station Twd Uppal” retains its actual GTFS bus-stop name; it does not provide Metro integration.

The native demo map is an offline schematic using supplied GTFS shape coordinates, with no street basemap, tile downloads or geocoding requests. Normal backend mode retains its existing map-source policy. The static-data permission does not establish permission for public live GPS redistribution, derived ETA use or persistent live-data retention.
