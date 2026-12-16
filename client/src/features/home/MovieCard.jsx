/**
 * MovieCard.jsx – Card component for browsing movies in the catalog
 */
import { useState } from 'react';
import { PosterPlaceholder } from '../../components/PosterPlaceholder';
import styles from './MovieCard.module.css';

// Direct local poster image paths for 100% reliability (no external network/CORS issues)
const POSTER_MAP = {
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

export function MovieCard({ movie, isSelected, onSelect }) {
  const [imageError, setImageError] = useState(false);
  const posterSrc = POSTER_MAP[movie.title] || movie.posterUrl;

  return (
    <div
      className={`${styles.card} ${isSelected ? styles.selected : ''}`}
      onClick={() => onSelect(movie)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(movie);
        }
      }}
      aria-pressed={isSelected}
    >
      <div className={styles.posterWrapper}>
        {posterSrc && !imageError ? (
          <img
            src={posterSrc}
            alt={`${movie.title} poster`}
            className={styles.posterImg}
            onError={() => setImageError(true)}
            loading="lazy"
          />
        ) : (
          <PosterPlaceholder
            title={movie.title}
            certificate={movie.certificate}
            durationMin={movie.durationMin}
            id={movie.id}
          />
        )}
        {isSelected && <div className={styles.selectedBadge}>Viewing Shows</div>}
      </div>

      <div className={styles.info}>
        <h3 className={styles.title}>{movie.title}</h3>
        <p className={styles.metaRow}>
          <span className={styles.certBadge}>{movie.certificate}</span>
          <span className={styles.separator}>·</span>
          <span className={styles.languages}>{movie.languages?.join(', ')}</span>
        </p>
        <p className={styles.genres}>{movie.genres?.join(' · ')}</p>
      </div>
    </div>
  );
}
