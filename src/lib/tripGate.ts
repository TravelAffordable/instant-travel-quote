import { toast } from 'sonner';
import { getTripDetails, isTripComplete } from '@/lib/tripDetails';

// Returns true when the guest has completed the trip form.
// If not, scrolls them back to the form and tells them why.
export function requireTrip(): boolean {
  if (isTripComplete(getTripDetails())) return true;
  document.getElementById('trip-search')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  toast.error('Please enter your travel dates and travellers first, then tap Search.');
  return false;
}
