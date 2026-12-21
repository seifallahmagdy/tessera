import { Ban, CircleCheck, ScanLine } from 'lucide-react';
import { Badge } from '@tessera/shared/ui.jsx';

export const TICKET_STATUS = {
  valid: { tone: 'success', label: 'Valid', icon: CircleCheck },
  used: { tone: 'primary', label: 'Checked in', icon: ScanLine },
  cancelled: { tone: 'danger', label: 'Cancelled', icon: Ban },
};

export const BOOKING_STATUS = {
  confirmed: { tone: 'success', label: 'Confirmed' },
  cancelled: { tone: 'neutral', label: 'Cancelled by you' },
  event_cancelled: { tone: 'danger', label: 'Event cancelled' },
};

export const TicketStatus = ({ status }) => {
  const s = TICKET_STATUS[status];
  return <Badge tone={s.tone} icon={s.icon}>{s.label}</Badge>;
};

export const BookingStatus = ({ status }) => {
  const s = BOOKING_STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
};

// Events stay "upcoming" for a few hours after they start, so tickets remain easy to reach at the door.
export const isUpcoming = (booking) => booking.status === 'confirmed' && new Date(booking.startsAt) > new Date(Date.now() - 6 * 3600e3);
