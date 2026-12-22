/** The clocks trucks run on in North America, in the words people use for them. */
export const ZONES = [
  ["America/New_York", "Eastern"],
  ["America/Chicago", "Central"],
  ["America/Denver", "Mountain"],
  ["America/Phoenix", "Arizona"],
  ["America/Los_Angeles", "Pacific"],
  ["America/Anchorage", "Alaska"],
  ["Pacific/Honolulu", "Hawaii"],
  ["America/Halifax", "Atlantic"],
  ["America/St_Johns", "Newfoundland"],
  ["America/Regina", "Saskatchewan"],
  ["America/Mexico_City", "Central Mexico"],
  ["America/Hermosillo", "Sonora"],
  ["America/Tijuana", "Baja California"],
  ["America/Cancun", "Quintana Roo"],
] as const;

export const zoneName = (zone: string): string =>
  ZONES.find(([id]) => id === zone)?.[1] ?? zone.replaceAll("_", " ");
