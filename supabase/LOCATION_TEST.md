# TransitGo location fix · December 3, 2026

The bus endpoint was verified active, and responded with the public feed
disabled. This APK does not activate GPS collection or display any bus
locations. Public use of the upstream feed is still pending clearance.

The **My location** button now explicitly draws a blue dot and shows
accuracy. The button requests a one-time foreground position, not a
continuous watch. Position is not stored. The server receives only a
coarse (0.05°) viewport for the public map, never the exact GPS point.
An approximate Android permission is still supported; when precise
permission is available the app can use GPS-level positioning.
Android Location services must be on. Device accuracy and native map
rendering still need verification on a physical phone.

The location test package installs separately (city.transitgo.app.locationcheck);
the original existing app and data do not need to be removed. Toggle this
test package at build time with TRANSITGO_LOCATION_CHECK=1. The regular app
package remains city.transitgo.app when the flag is not set.
