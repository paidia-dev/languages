const radians = (degrees) => (degrees * Math.PI) / 180;

/** The shortest way over the globe between two places, in kilometres. */
export function distance([lat1, lon1], [lat2, lon2]) {
  const [a, b] = [radians(lat1), radians(lat2)];
  const angle = Math.acos(
    Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos(radians(lon2 - lon1)),
  );
  return 6371 * angle;
}
