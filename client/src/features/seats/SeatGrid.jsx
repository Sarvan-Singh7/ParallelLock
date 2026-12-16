/**
 * SeatGrid.jsx – Indian cinema seat grid layout:
 * - Back rows (highest price tier, GOLD) at top; front rows (SILVER) closest to screen at bottom
 * - Exact 1..12 seat numbering matching center aisle (1-6 | aisle | 7-12)
 * - Fully blocked rows rendered as a clear Walkway / Exit aisle divider
 */
import { useMemo } from 'react';
import { Seat } from './Seat';
import styles from './SeatGrid.module.css';

export function SeatGrid({ seats, selectedSeats, onToggleSeat }) {
  const selectedSeatIds = useMemo(
    () => new Set(selectedSeats.map((s) => s.id)),
    [selectedSeats]
  );

  // Organize rows back-to-front (H down to A) grouped into GOLD (back) and SILVER (front, closest to screen)
  const { orderedTiers, walkwayRow } = useMemo(() => {
    const rowMap = {};
    let blockedWalkway = null;

    seats.forEach((seat) => {
      if (!rowMap[seat.row]) {
        rowMap[seat.row] = {
          rowLetter: seat.row,
          tier: seat.tier,
          pricePaise: seat.pricePaise,
          gridRow: seat.gridRow,
          seats: [],
        };
      }
      rowMap[seat.row].seats.push(seat);
    });

    const tierMap = {};
    Object.values(rowMap).forEach((rowObj) => {
      rowObj.seats.sort((a, b) => a.number - b.number);
      const isEntirelyBlocked = rowObj.seats.every((s) => s.status === 'BLOCKED');
      if (isEntirelyBlocked) {
        blockedWalkway = rowObj.rowLetter;
        return;
      }

      if (!tierMap[rowObj.tier]) {
        tierMap[rowObj.tier] = {
          tier: rowObj.tier,
          pricePaise: rowObj.pricePaise,
          rows: [],
        };
      }
      tierMap[rowObj.tier].rows.push(rowObj);
    });

    // Sort rows back-to-front (highest gridRow / H at top, A closest to screen at bottom)
    Object.values(tierMap).forEach((t) => {
      t.rows.sort((a, b) => b.gridRow - a.gridRow);
    });

    // Most expensive tier (GOLD) at top (back rows), cheapest tier (SILVER) at bottom (front rows near screen)
    const sortedTiers = Object.values(tierMap).sort((a, b) => b.pricePaise - a.pricePaise);
    return { orderedTiers: sortedTiers, walkwayRow: blockedWalkway };
  }, [seats]);

  return (
    <div className={styles.gridContainer}>
      {/* Tier Sections (Back-to-Front) */}
      <div className={styles.tiersWrapper}>
        {orderedTiers.map((tierData, tierIdx) => (
          <div key={tierData.tier} className={styles.tierWrapper}>
            <div className={styles.tierSection}>
              <div className={styles.tierHeader}>
                <span className={styles.tierName}>{tierData.tier}</span>
                <span className={styles.tierDot}>·</span>
                <span className={styles.tierPrice}>
                  ₹{(tierData.pricePaise / 100).toFixed(2)}
                </span>
              </div>

              <div className={styles.rowsList}>
                {tierData.rows.map(({ rowLetter, seats: rowSeats }) => (
                  <div key={rowLetter} className={styles.seatRow}>
                    <span className={styles.rowLabel}>{rowLetter}</span>

                    <div className={styles.seatsBlock}>
                      {/* Left Wing: Seats 1 - 6 */}
                      <div className={styles.aisleGroup}>
                        {rowSeats
                          .filter((s) => s.number <= 6)
                          .map((seat) => (
                            <Seat
                              key={seat.id}
                              seat={seat}
                              isSelected={selectedSeatIds.has(seat.id)}
                              onToggle={onToggleSeat}
                            />
                          ))}
                      </div>

                      {/* Right Wing: Seats 7 - 12 */}
                      <div className={styles.aisleGroup}>
                        {rowSeats
                          .filter((s) => s.number >= 7)
                          .map((seat) => (
                            <Seat
                              key={seat.id}
                              seat={seat}
                              isSelected={selectedSeatIds.has(seat.id)}
                              onToggle={onToggleSeat}
                            />
                          ))}
                      </div>
                    </div>

                    <span className={styles.rowLabel}>{rowLetter}</span>
                  </div>
                ))}
              </div>
            </div>

            {tierIdx === 0 && walkwayRow && (
              <div className={styles.walkwayDivider} aria-label={`Row ${walkwayRow} Walkway`}>
                <span className={styles.walkwayLine} />
                <span className={styles.walkwayLabel}>ROW {walkwayRow} · WALKWAY / CORRIDOR</span>
                <span className={styles.walkwayLine} />
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Screen Indicator at Bottom (Front Rows Closest to Screen) */}
      <div className={styles.screenArea}>
        <div className={styles.screenCurve} />
        <span className={styles.screenText}>ALL EYES THIS WAY</span>
      </div>
    </div>
  );
}
