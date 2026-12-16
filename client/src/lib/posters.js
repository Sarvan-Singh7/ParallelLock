/**
 * posters.js – Reliable local poster map shared across Catalog, Checkout, Ticket & My Bookings
 */

export const POSTER_MAP = {
  'Ramayana: The Legend of Prince Rama': '/posters/ramayana.png',
  'Godzilla x Kong: The New Empire': '/posters/godzilla-x-kong.jpg',
  'Kalki 2898 AD': '/posters/kalki-2898-ad.jpg',
  'Dune: Part Two': '/posters/dune-part-two.jpg',
  'Stree 2: Sarkate Ka Aatank': '/posters/stree-2.jpg',
  'Oppenheimer': '/posters/oppenheimer.jpg',
  'Spider-Man: Beyond the Spider-Verse': '/posters/spider-man.jpg',
  'Interstellar (IMAX Re-Release)': '/posters/interstellar.jpg',
  'The Last Orbit': '/posters/the-last-orbit.jpg',
  'Where Tides Return': '/posters/where-tides-return.jpg',
  'Neon After Midnight': '/posters/neon-after-midnight.jpg',
  'The Sunday Garden': '/posters/the-sunday-garden.jpg',
  'Beyond the Ridge': '/posters/beyond-the-ridge.jpg',
};

export function getPosterUrl(title, fallbackUrl) {
  return (title && POSTER_MAP[title]) || fallbackUrl || '';
}
