# Where is a bike free? What a bike-share service sends, shortened from
# the standard GBFS, becomes a picture: a bike is ●, an empty dock is ○.
{ last_updated: 1798617600, ttl: 60, data: { stations: [
  { station_id: "7", name: "Harbour", is_renting: true,
    num_bikes_available: 3, num_docks_available: 9 },
  { station_id: "12", name: "Old Market", is_renting: true,
    num_bikes_available: 0, num_docks_available: 10 },
  { station_id: "31", name: "University", is_renting: true,
    num_bikes_available: 11, num_docks_available: 4 },
  { station_id: "44", name: "Museum", is_renting: false,
    num_bikes_available: 6, num_docks_available: 2 },
  { station_id: "58", name: "Station", is_renting: true,
    num_bikes_available: 7, num_docks_available: 9 }
] } }

| .data.stations
| map(select(.is_renting and .num_bikes_available > 0))
| sort_by(-.num_bikes_available)
| map({ (.name): ("●" * .num_bikes_available
                + "○" * .num_docks_available) })
| add
