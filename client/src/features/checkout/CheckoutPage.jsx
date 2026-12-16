/**
 * CheckoutPage.jsx – Milestone 7 Hold Countdown, Payment, and Ticket Confirmation
 */
import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { api } from '../../lib/apiClient';
import { adaptBooking } from '../../lib/adapters';
import { TicketCard } from './TicketCard';
import { ErrorBanner } from '../../components/ErrorBanner';
import { PosterPlaceholder } from '../../components/PosterPlaceholder';
import {
  formatRupeesDecimal,
  formatShowDate,
  formatShowTime,
  groupSeatsByTier,
} from '../../lib/format';
import { getPosterUrl } from '../../lib/posters';
import styles from './CheckoutPage.module.css';

export function CheckoutPage() {
  const { bookingId } = useParams();
  const navigate = useNavigate();

  const [booking, setBooking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isPaying, setIsPaying] = useState(false);
  const [selectedMethod, setSelectedMethod] = useState('MOCK');
  const [remainingSeconds, setRemainingSeconds] = useState(null);
  const [posterError, setPosterError] = useState(false);

  // Fetch booking details
  const fetchBooking = async () => {
    try {
      setLoading(true);
      const data = await api.get(`/bookings/${bookingId}`);
      const adapted = adaptBooking(data.booking, data.serverTime);
      setBooking(adapted);

      if (adapted?.displayStatus === 'ACTIVE_HOLD' && adapted?.holdExpiresAt) {
        const serverTimeMs = data.serverTime ? new Date(data.serverTime).getTime() : Date.now();
        const serverOffset = Date.now() - serverTimeMs;
        const adjustedNow = Date.now() - serverOffset;
        const diffMs = new Date(adapted.holdExpiresAt).getTime() - adjustedNow;
        setRemainingSeconds(Math.max(0, Math.floor(diffMs / 1000)));
      }
    } catch (err) {
      setError(err.message || 'Could not load booking.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBooking();
  }, [bookingId]);

  // Countdown timer effect
  useEffect(() => {
    if (remainingSeconds === null || booking?.displayStatus !== 'ACTIVE_HOLD') return;

    if (remainingSeconds <= 0) {
      setBooking((prev) => (prev ? { ...prev, displayStatus: 'EXPIRED', status: 'EXPIRED' } : prev));
      return;
    }

    const interval = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setBooking((b) => (b ? { ...b, displayStatus: 'EXPIRED', status: 'EXPIRED' } : b));
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [remainingSeconds, booking?.displayStatus]);

  // Handle Pay CTA
  const handlePayment = async () => {
    setIsPaying(true);
    setError(null);
    try {
      const res = await api.post(`/bookings/${bookingId}/pay`, {
        method: 'MOCK',
        idempotencyKey: `pay-${bookingId}-${Date.now()}`,
      });

      // Update booking with confirmed status and ticket data
      setBooking(adaptBooking(res.booking));
    } catch (err) {
      setError(err.message || 'Payment processing failed. Please try again.');
      // Refresh booking in case it expired while paying
      fetchBooking();
    } finally {
      setIsPaying(false);
    }
  };

  // Handle Release Hold
  const handleRelease = async () => {
    if (booking?.displayStatus === 'PROCESSING_PAYMENT' || booking?.status === 'PAYMENT_PENDING') {
      setError('Payment is currently processing. Your reservation cannot be cancelled right now.');
      return;
    }
    try {
      await api.delete(`/bookings/${bookingId}`);
      navigate('/');
    } catch (err) {
      setError(err.message || 'Could not release hold.');
    }
  };

  if (loading) {
    return (
      <div className={styles.loadingWrapper}>
        <div className={styles.spinner} />
        <p>Loading your booking summary...</p>
      </div>
    );
  }

  // If already confirmed, render the verified ticket card
  if (booking?.status === 'CONFIRMED') {
    return <TicketCard booking={booking} />;
  }

  // If refund in progress
  if (booking?.status === 'REFUND_PENDING' || booking?.displayStatus === 'REFUND_PENDING') {
    return (
      <div className={styles.expiredWrapper}>
        <div className={styles.expiredCard} style={{ borderColor: '#f59e0b' }}>
          <span className={styles.expiredIcon} style={{ color: '#d97706' }}>🔄</span>
          <h2 className={styles.expiredTitle}>Refund in progress</h2>
          <p className={styles.expiredText}>
            Your payment was received, but the selected seats were no longer available.
            A full refund has been initiated to your original payment method.
          </p>
          <Link to="/" className={styles.rebookBtn}>
            Return to movies & select seats →
          </Link>
        </div>
      </div>
    );
  }

  // If refunded
  if (booking?.status === 'REFUNDED' || booking?.displayStatus === 'REFUNDED') {
    return (
      <div className={styles.expiredWrapper}>
        <div className={styles.expiredCard} style={{ borderColor: '#6b7280' }}>
          <span className={styles.expiredIcon} style={{ color: '#4b5563' }}>↩️</span>
          <h2 className={styles.expiredTitle}>Payment refunded</h2>
          <p className={styles.expiredText}>
            This booking has been refunded. The seats were released and your payment was returned.
          </p>
          <Link to="/" className={styles.rebookBtn}>
            Return to movies & select seats →
          </Link>
        </div>
      </div>
    );
  }

  // If expired
  if (booking?.status === 'EXPIRED') {
    return (
      <div className={styles.expiredWrapper}>
        <div className={styles.expiredCard}>
          <span className={styles.expiredIcon}>◷</span>
          <h2 className={styles.expiredTitle}>Hold expired</h2>
          <p className={styles.expiredText}>
            Your 8-minute seat reservation has ended and the seats have been released back to
            other moviegoers.
          </p>
          <Link to="/" className={styles.rebookBtn}>
            Return to movies & select seats →
          </Link>
        </div>
      </div>
    );
  }

  // Format countdown minutes and seconds: MM:SS
  const mins = Math.floor((remainingSeconds || 0) / 60);
  const secs = (remainingSeconds || 0) % 60;
  const timeFormatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  const seatNames = booking?.seats?.map((s) => `${s.row}${s.number}`).join(' & ');
  const { groups, totalPaise: computedSeatsPaise } = groupSeatsByTier(booking?.seats || []);
  const effectiveTotalPaise =
    booking?.seats?.length && computedSeatsPaise > 0
      ? computedSeatsPaise
      : Number(booking?.totalPaise || 0);
  const totalInRupees = formatRupeesDecimal(effectiveTotalPaise);
  const resolvedPoster = getPosterUrl(booking?.movieTitle, booking?.posterUrl || booking?.moviePosterUrl);

  return (
    <div className={styles.checkoutWrapper}>
      {/* Stepper matching Figma Page 6 */}
      <div className={styles.stepper}>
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
        <div className={`${styles.step} ${styles.stepActive}`}>
          <span className={styles.stepNum}>3</span>
          <span className={styles.stepText}>Payment</span>
        </div>
        <div className={styles.stepDivider} />
        <div className={styles.step}>
          <span className={styles.stepNum}>4</span>
          <span className={styles.stepText}>Ticket</span>
        </div>
      </div>

      <div className={styles.pageHeader}>
        <span className={styles.eyebrow}>YOUR SEATS ARE HELD</span>
        <h1 className={styles.mainTitle}>Make it official.</h1>
        <p className={styles.subtitle}>
          Complete the demo payment before your hold ends.
        </p>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      <div className={styles.layoutGrid}>
        {/* Left Column: Countdown & Payment Methods */}
        <div className={styles.mainColumn}>
          {/* Countdown Timer Card */}
          <div className={styles.timerCard}>
            <div className={styles.timerHeader}>
              <span className={styles.timerNumber}>{timeFormatted}</span>
              <span className={styles.timerBadge}>REMAINING</span>
            </div>
            <p className={styles.timerInfo}>
              <strong>{seatNames}</strong> are held by you
            </p>
            <p className={styles.timerSub}>8-minute hold · Row-level locked in DB</p>
          </div>

          {/* Payment Methods */}
          <div className={styles.paymentSection}>
            <h3 className={styles.sectionTitle}>Choose a payment method</h3>

            <div className={styles.methodList}>
              {/* UPI Option */}
              <div className={`${styles.methodOption} ${styles.methodDisabled}`}>
                <span className={styles.methodName}>UPI</span>
                <span className={styles.plannedBadge}>PLANNED</span>
              </div>

              {/* Card Option */}
              <div className={`${styles.methodOption} ${styles.methodDisabled}`}>
                <span className={styles.methodName}>Card</span>
                <span className={styles.plannedBadge}>PLANNED</span>
              </div>

              {/* Mock Payment Option */}
              <div
                className={`${styles.methodOption} ${styles.methodActive}`}
                onClick={() => setSelectedMethod('MOCK')}
              >
                <span className={styles.methodName}>Mock</span>
                <span className={styles.demoBadge}>DEMO ONLY</span>
              </div>
            </div>

            <div className={styles.disclaimerBox}>
              <p>
                <strong>A movie night. A mock payment.</strong>
                <br />
                This is a payment demo. No money will be charged and no financial details are
                required.
              </p>
              <span className={styles.mockAmountPill}>Mock · ₹{totalInRupees}</span>
            </div>

            {booking?.displayStatus === 'PROCESSING_PAYMENT' && (
              <div style={{ backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '8px', padding: '12px 16px', marginBottom: '16px', color: '#1e40af' }}>
                <strong>Payment In Progress:</strong> We are securing your booking with the payment provider. Please do not refresh.
              </div>
            )}

            <button
              type="button"
              className={styles.payBtn}
              onClick={handlePayment}
              disabled={isPaying || remainingSeconds <= 0 || booking?.displayStatus !== 'ACTIVE_HOLD'}
            >
              {isPaying || booking?.displayStatus === 'PROCESSING_PAYMENT'
                ? 'Processing payment...'
                : `Pay ₹${totalInRupees} · Demo`}
            </button>

            <button
              type="button"
              className={styles.releaseBtn}
              onClick={handleRelease}
              disabled={isPaying || booking?.displayStatus === 'PROCESSING_PAYMENT'}
            >
              Cancel and release hold
            </button>
          </div>
        </div>

        {/* Right Column: Order Summary Sidebar */}
        <div className={styles.sidebarColumn}>
          <div className={styles.summaryCard}>
            <span className={styles.summaryEyebrow}>YOUR MOVIE NIGHT</span>

            <div className={styles.summaryMovieRow}>
              <div className={styles.summaryPosterBox}>
                {resolvedPoster && !posterError ? (
                  <img
                    src={resolvedPoster}
                    alt={`${booking?.movieTitle} poster`}
                    className={styles.summaryPosterImg}
                    onError={() => setPosterError(true)}
                  />
                ) : (
                  <PosterPlaceholder
                    title={booking?.movieTitle}
                    certificate={booking?.movieCertificate}
                    durationMin={booking?.movieDurationMin}
                    id={booking?.movieId || booking?.id}
                  />
                )}
              </div>
              <div className={styles.summaryMovieInfo}>
                <h2 className={styles.summaryMovieTitle}>{booking?.movieTitle}</h2>
                <p className={styles.summaryMovieMeta}>
                  {booking?.movieCertificate} · {booking?.movieLanguages?.join(', ')} · {booking?.format}
                </p>
                <span className={styles.ticketCountPill}>
                  {booking?.seats?.length || 0} {booking?.seats?.length === 1 ? 'ticket' : 'tickets'}
                </span>
              </div>
            </div>

            <div className={styles.divider} />

            <div className={styles.summaryItem}>
              <span className={styles.summaryLabel}>CINEMA & SCREEN</span>
              <span className={styles.summaryVal}>
                {booking?.theaterName} · Screen {booking?.screenNumber}
              </span>
              <span className={styles.summarySub}>{booking?.theaterCity}</span>
            </div>

            <div className={styles.summaryItem}>
              <span className={styles.summaryLabel}>SHOWTIME</span>
              <span className={styles.summaryVal}>{formatShowDate(booking?.startsAt)}</span>
              <span className={styles.summarySub}>{formatShowTime(booking?.startsAt)} IST</span>
            </div>

            <div className={styles.summaryItem}>
              <span className={styles.summaryLabel}>SEATS ({booking?.seats?.length})</span>
              <div className={styles.seatsBadgeList}>
                {booking?.seats?.map((s) => (
                  <span key={s.id} className={styles.seatBadgeItem}>
                    {s.row}{s.number} · {s.tier} · Held by you
                  </span>
                ))}
              </div>
            </div>

            <div className={styles.divider} />

            <div className={styles.breakdownList}>
              {groups.map((g) => (
                <div key={`${g.tier}-${g.unitPaise}`} className={styles.breakdownRow}>
                  <span>
                    {g.tierLabel} · {g.count} × ₹{formatRupeesDecimal(g.unitPaise)}
                  </span>
                  <span className={styles.breakdownAmt}>
                    ₹{formatRupeesDecimal(g.subtotalPaise)}
                  </span>
                </div>
              ))}
            </div>

            <div className={styles.totalRow}>
              <span>Total</span>
              <span className={styles.grandTotal}>₹{totalInRupees}</span>
            </div>
            <p className={styles.totalNote}>
              No additional fees. Demo amount only.
              <br />
              Booking reference · {booking?.ref}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
