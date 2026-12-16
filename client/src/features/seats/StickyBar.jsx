/**
 * StickyBar.jsx – Bottom summary bar for seat selection matching Figma Page 5
 */
import { formatRupeesDecimal, formatTierBreakdown, groupSeatsByTier } from '../../lib/format';
import styles from './StickyBar.module.css';

export function StickyBar({ selectedSeats, maxSeats, onHold, isSubmitting }) {
  const selectedCount = selectedSeats.length;
  const { groups, totalPaise } = groupSeatsByTier(selectedSeats);
  const seatNames = selectedSeats.map((s) => `${s.row}${s.number}`).join(', ');
  const breakdown = formatTierBreakdown(groups);

  const isReady = selectedCount > 0;

  return (
    <div className={styles.stickyBar}>
      <div className={styles.container}>
        <div className={styles.infoGroup}>
          <div className={styles.statusLine}>
            <span className={styles.counter}>
              {selectedCount} of {maxSeats} seats selected
            </span>
            <span className={styles.dot}>·</span>
            <span className={styles.badgeNotHeld}>Not held yet</span>
          </div>

          <p className={styles.subtext}>
            {isReady
              ? `Proceed to check availability and hold ${selectedCount === 1 ? 'this seat' : `all ${selectedCount} seats`} for payment.`
              : `Tap available seats above to select up to ${maxSeats} tickets.`}
          </p>

          {isReady && (
            <div className={styles.selectionDetails}>
              <span className={styles.seatPills}>{seatNames}</span>
              <span className={styles.dot}>·</span>
              <span className={styles.breakdownText}>{breakdown}</span>
            </div>
          )}
        </div>

        <div className={styles.ctaGroup}>
          {isReady && (
            <div className={styles.totalStack}>
              <span className={styles.totalCaption}>Total</span>
              <span className={styles.priceTag}>₹{formatRupeesDecimal(totalPaise)}</span>
            </div>
          )}

          <button
            type="button"
            className={styles.holdBtn}
            onClick={onHold}
            disabled={!isReady || isSubmitting}
          >
            {isSubmitting ? 'Securing seats...' : 'Proceed →'}
          </button>
        </div>
      </div>
    </div>
  );
}
