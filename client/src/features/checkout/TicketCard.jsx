/**
 * TicketCard.jsx – Confirmed Ticket presentation matching Figma Page 7
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { adaptBooking } from '../../lib/adapters';
import {
  formatRupeesDecimal,
  formatShowDate,
  formatShowTime,
  formatTierBreakdown,
  groupSeatsByTier,
} from '../../lib/format';
import { getPosterUrl } from '../../lib/posters';
import { PosterPlaceholder } from '../../components/PosterPlaceholder';
import styles from './TicketCard.module.css';

function DemoQrGraphic() {
  return (
    <svg
      className={styles.qrSvg}
      viewBox="0 0 64 64"
      width="56"
      height="56"
      aria-hidden="true"
    >
      {/* Top-left finder */}
      <rect x="4" y="4" width="18" height="18" rx="2" fill="none" stroke="#232759" strokeWidth="3.5" />
      <rect x="9.5" y="9.5" width="7" height="7" rx="1" fill="#232759" />
      {/* Top-right finder */}
      <rect x="42" y="4" width="18" height="18" rx="2" fill="none" stroke="#232759" strokeWidth="3.5" />
      <rect x="47.5" y="9.5" width="7" height="7" rx="1" fill="#232759" />
      {/* Bottom-left finder */}
      <rect x="4" y="42" width="18" height="18" rx="2" fill="none" stroke="#232759" strokeWidth="3.5" />
      <rect x="9.5" y="47.5" width="7" height="7" rx="1" fill="#232759" />
      {/* Deterministic decorative pattern */}
      <rect x="27" y="6" width="5" height="5" fill="#232759" />
      <rect x="34" y="12" width="4" height="4" fill="#232759" />
      <rect x="27" y="18" width="6" height="5" fill="#232759" />
      <rect x="6" y="27" width="5" height="5" fill="#232759" />
      <rect x="15" y="28" width="6" height="4" fill="#232759" />
      <rect x="27" y="27" width="10" height="10" rx="1.5" fill="#ff5a5f" />
      <rect x="42" y="28" width="6" height="5" fill="#232759" />
      <rect x="53" y="27" width="6" height="6" fill="#232759" />
      <rect x="27" y="42" width="5" height="6" fill="#232759" />
      <rect x="36" y="44" width="6" height="5" fill="#232759" />
      <rect x="48" y="42" width="6" height="6" fill="#232759" />
      <rect x="31" y="53" width="6" height="6" fill="#232759" />
      <rect x="43" y="53" width="5" height="6" fill="#232759" />
      <rect x="53" y="52" width="6" height="7" fill="#232759" />
    </svg>
  );
}

export function TicketCard({ booking }) {
  const [posterError, setPosterError] = useState(false);
  const adapted = adaptBooking(booking);
  const {
    id,
    ref,
    totalPaise,
    movieId,
    movieTitle,
    movieCertificate,
    movieLanguages,
    movieDurationMin,
    moviePosterUrl,
    posterUrl,
    theaterName,
    theaterAddress,
    theaterCity,
    screenNumber,
    startsAt,
    format,
    seats = [],
  } = adapted || {};

  const refCode = ref || `PL-26-${String(id).padStart(5, '0')}`;
  const seatNames = seats.map((s) => s.label || `${s.row}${s.number}`).join(', ');
  const { groups, totalPaise: computedSeatsPaise } = groupSeatsByTier(seats);
  const effectiveTotalPaise = seats.length > 0 && computedSeatsPaise > 0 ? computedSeatsPaise : Number(totalPaise || 0);

  const tierHeading =
    groups.length === 1
      ? `${groups[0].tier} · ${seats.length} ${seats.length === 1 ? 'SEAT' : 'SEATS'}`
      : groups.length > 1
        ? `${groups.map((g) => `${g.tierLabel} (${g.labels.join(', ')})`).join(' · ')}`
        : `SEATS · ${seats.length}`;

  const breakdownText = formatTierBreakdown(groups);
  const resolvedPoster = getPosterUrl(movieTitle, posterUrl || moviePosterUrl);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className={styles.ticketWrapper}>
      {/* Stepper matching Figma Page 7 */}
      <div className={`${styles.stepper} no-print`}>
        <div className={`${styles.step} ${styles.stepDone}`}>
          <span className={styles.stepNum}>✓</span>
          <span className={styles.stepText}>Show</span>
        </div>
        <div className={styles.stepDivider} />
        <div className={`${styles.step} ${styles.stepDone}`}>
          <span className={styles.stepNum}>✓</span>
          <span className={styles.stepText}>Seats</span>
        </div>
        <div className={styles.stepDivider} />
        <div className={`${styles.step} ${styles.stepDone}`}>
          <span className={styles.stepNum}>✓</span>
          <span className={styles.stepText}>Payment</span>
        </div>
        <div className={styles.stepDivider} />
        <div className={`${styles.step} ${styles.stepActive}`}>
          <span className={styles.stepNum}>4</span>
          <span className={styles.stepText}>Ticket</span>
        </div>
      </div>

      <div className={`${styles.celebrationHeader} no-print`}>
        <div className={styles.successCircle} aria-hidden="true">✓</div>
        <h1 className={styles.celebrationTitle}>You're going to the movies.</h1>
        <p className={styles.celebrationSubtitle}>
          Your demo booking is confirmed. Let the countdown to showtime begin.
        </p>
      </div>

      {/* The Printable Ticket Card */}
      <div className={styles.ticketCard} id="printable-ticket">
        {/* Ticket Header */}
        <div className={styles.cardTop}>
          <div className={styles.brandMark}>
            <span className={styles.brandLockup}>ParallelLock</span>
            <span className={styles.brandAccent} />
          </div>
          <div className={styles.refGroup}>
            <span className={styles.refLabel}>BOOKING REF</span>
            <span className={styles.refCode}>{refCode}</span>
          </div>
        </div>

        {/* Upper Stub: Poster + Film & Cinema Info */}
        <div className={styles.cardBody}>
          <div className={styles.ticketMainRow}>
            <div className={styles.posterBox}>
              {resolvedPoster && !posterError ? (
                <img
                  src={resolvedPoster}
                  alt={`${movieTitle} poster`}
                  className={styles.posterImg}
                  onError={() => setPosterError(true)}
                />
              ) : (
                <PosterPlaceholder
                  title={movieTitle}
                  certificate={movieCertificate}
                  durationMin={movieDurationMin}
                  id={movieId || id}
                />
              )}
            </div>

            <div className={styles.ticketDetailsCol}>
              <span className={styles.confirmedBadge}>✓ Confirmed · Demo</span>
              <h2 className={styles.movieTitle}>{movieTitle}</h2>
              <p className={styles.movieDetails}>
                {movieCertificate} · {movieLanguages?.join(', ') || 'Hindi'} · {format || '2D'} ·{' '}
                {movieDurationMin || 138}m
              </p>

              <div className={styles.venueInfo}>
                <p className={styles.theaterName}>{theaterName}</p>
                <p className={styles.theaterAddress}>
                  {theaterAddress ? `${theaterAddress}, ` : ''}
                  {theaterCity} · Screen {screenNumber}
                </p>
              </div>

              <div className={styles.specGrid}>
                <div className={styles.specItem}>
                  <span className={styles.specLabel}>DATE & TIME</span>
                  <span className={styles.specValue}>{formatShowDate(startsAt)}</span>
                  <span className={styles.specTime}>{formatShowTime(startsAt)} IST</span>
                </div>

                <div className={styles.specItem}>
                  <span className={styles.specLabel}>{tierHeading}</span>
                  <span className={styles.specSeats}>{seatNames}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Perforated Tear Line */}
          <div className={styles.perforation}>
            <span className={styles.notchLeft} aria-hidden="true" />
            <div className={styles.dashedLine} />
            <span className={styles.notchRight} aria-hidden="true" />
          </div>

          {/* Lower Stub: QR + Accurate Dynamic Price Breakdown */}
          <div className={styles.lowerStub}>
            <div className={styles.qrSection}>
              <div className={styles.qrCodeBox}>
                <DemoQrGraphic />
                <span className={styles.qrTag}>DEMO QR</span>
              </div>
              <div className={styles.qrText}>
                <strong>Non-scannable demo ticket</strong>
                <p>
                  QR placeholder only. This fictional booking is not valid for cinema entry. No
                  real payment was made.
                </p>
              </div>
            </div>

            <div className={styles.totalRow}>
              <span className={styles.totalLabel}>DEMO TOTAL</span>
              <span className={styles.totalAmount}>₹{formatRupeesDecimal(effectiveTotalPaise)}</span>
              {breakdownText && <span className={styles.totalCalc}>{breakdownText}</span>}
            </div>
          </div>
        </div>
      </div>

      {/* Ticket Actions */}
      <div className={`${styles.actionsBar} no-print`}>
        <button type="button" onClick={handlePrint} className={styles.printBtn}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="6 9 6 2 18 2 18 9" />
            <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
            <rect x="6" y="14" width="12" height="8" />
          </svg>
          Print ticket / Save PDF
        </button>
        <Link to="/my-bookings" className={styles.bookingsBtn}>
          My bookings →
        </Link>
      </div>

      <p className={`${styles.footnote} no-print`}>Find this ticket anytime in My bookings.</p>
    </div>
  );
}
