import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { bookingNameSchema, bookingWhatsAppSchema, bookingBudgetSchema, HOTEL_BATCH_SIZE, matchBudgetHotels } from '@/lib/bookingSelection';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { format, addDays, differenceInCalendarDays } from 'date-fns';
import { ArrowLeft, ArrowRight, BedDouble, CalendarIcon, Check, CheckCircle2, Clock, MapPin, Star, Users, Utensils } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { DestinationImageMenu } from '@/components/DestinationImageMenu';
import { SEO } from '@/components/SEO';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Calendar } from '@/components/ui/calendar';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { DestinationTile } from '@/components/cards/DestinationTile';
import { ExperienceCard } from '@/components/cards/ExperienceCard';
import { AccommodationCard } from '@/components/cards/AccommodationCard';
import { InlineHotelQuote } from '@/components/cards/InlineHotelQuote';
import { isPickMode } from '@/lib/pickMode';
import { getCheapestGroupPrice } from '@/lib/groupPricing';
import { useFeaturedHotels } from '@/hooks/useFeaturedHotels';

import { BookingSummary } from '@/components/common/BookingSummary';
import { ResponsiveImage } from '@/components/common/ResponsiveImage';
import { ErrorState } from '@/components/common/ErrorState';
import { catalogueDestinations, getCatalogueDestination } from '@/data/destinationCatalogue';
import { getDestinationPage } from '@/data/destinationPages';
import { getHotelsByDestination, getPackagesByDestination, packages } from '@/data/travelData';
import { calculatePackagePrice } from '@/data/packagePricing';
import { classifyHotels } from '@/lib/accommodationTiers';
import { isGenericHotelName, getDurbanHotelStars } from '@/data/durbanHotelStars';
import { getUmhlangaHotelStars } from '@/data/umhlangaHotelStars';
import { verifiedStars } from '@/lib/verifiedStars';
import { getStayAvailability, isAvailabilityTracked } from '@/data/krugerAvailability';
import { cn } from '@/lib/utils';
import { mealBasis } from '@/lib/accommodationTiers';
import { trackBookingConversion } from '@/lib/adsConversion';
import { getGoldenMileStayTotal } from '@/data/goldenMileRateCalendar';
import {
  childBandCounts,
  fromDateString,
  getTripDetails,
  isTripComplete,
  saveTripDetails,
  toDateString,
} from '@/lib/tripDetails';



type Step = 'destination' | 'experience' | 'dates' | 'travellers' | 'accommodation' | 'review' | 'received';

const STEP_LABELS: { id: Step; label: string }[] = [
  { id: 'destination', label: 'Destination' },
  { id: 'experience', label: 'Experience' },
  { id: 'dates', label: 'Dates' },
  { id: 'travellers', label: 'Travellers' },
  { id: 'accommodation', label: 'Stay' },
  { id: 'review', label: 'Review' },
];

const EXTRAS = [
  { id: 'airport-shuttle', label: 'Airport / home shuttle transfer', price: 450 },
  { id: 'spa', label: '60 minute full body massage', price: 550 },
  { id: 'photo', label: 'Holiday photo session', price: 750 },
];

function parseDate(value: string | null): Date | undefined {
  if (!value) return undefined;
  // yyyy-MM-dd is read as a local date so it never shifts by a day.
  const local = fromDateString(value);
  if (local) return local;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/**
 * Trip details the guest already gave us — from the link they clicked (package
 * card or home search) or, failing that, from the search saved on the destination
 * pages. When complete, the booking steps don't ask for them again.
 */
function initialTripFor(params: URLSearchParams) {
  const oneDayLink = params.get('oneDay') === '1';
  const urlCheckIn = parseDate(params.get('checkIn'));
  const urlCheckOut = parseDate(params.get('checkOut'));
  const urlComplete = !oneDayLink && Boolean(urlCheckIn && urlCheckOut && urlCheckOut > urlCheckIn);

  if (urlComplete) {
    return {
      checkIn: urlCheckIn,
      checkOut: urlCheckOut,
      adults: Number(params.get('adults') ?? 2) || 2,
      infants: Number(params.get('c02') ?? 0) || 0,
      kids: Number(params.get('c312') ?? 0) || 0,
      teens: Number(params.get('c1317') ?? 0) || 0,
      prefilled: true,
      fromUrl: true,
    };
  }

  const saved = getTripDetails();
  if (!oneDayLink && !params.get('checkIn') && isTripComplete(saved)) {
    const bands = childBandCounts(saved.childAges);
    return {
      checkIn: fromDateString(saved.checkIn),
      checkOut: fromDateString(saved.checkOut),
      adults: saved.adults,
      infants: bands.infants,
      kids: bands.kids,
      teens: bands.teens,
      prefilled: true,
      fromUrl: false,
    };
  }

  return {
    checkIn: urlCheckIn,
    checkOut: urlCheckOut,
    adults: Number(params.get('adults') ?? 2) || 2,
    infants: Number(params.get('c02') ?? 0) || 0,
    kids: Number(params.get('c312') ?? 0) || 0,
    teens: Number(params.get('c1317') ?? 0) || 0,
    prefilled: false,
    fromUrl: false,
  };
}

export default function BookingPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [initialTrip] = useState(() => initialTripFor(params));
  // When the guest already gave dates and group, hide those fields (shown as a summary instead).
  const [editingTrip, setEditingTrip] = useState(false);
  const tripLocked = initialTrip.prefilled && !editingTrip;

  const [destinationSlug, setDestinationSlug] = useState(params.get('destination') ?? '');
  const [packageId, setPackageId] = useState(params.get('package') ?? '');
  const [oneDay, setOneDay] = useState(params.get('oneDay') === '1');
  const [tourDate, setTourDate] = useState<Date | undefined>(parseDate(params.get('date')));
  const [checkIn, setCheckIn] = useState<Date | undefined>(initialTrip.checkIn);
  const [checkOut, setCheckOut] = useState<Date | undefined>(initialTrip.checkOut);
  const [tourDateOpen, setTourDateOpen] = useState(false);
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkOutOpen, setCheckOutOpen] = useState(false);

  const [adults, setAdults] = useState(initialTrip.adults);
  const [infants, setInfants] = useState(initialTrip.infants);
  const [kids, setKids] = useState(initialTrip.kids);
  const [teens, setTeens] = useState(initialTrip.teens);
  const [hotelId, setHotelId] = useState<string>();
  const [quotesOpen, setQuotesOpen] = useState(false);
  const [selectedExtras, setSelectedExtras] = useState<string[]>([]);
  const [rooms, setRooms] = useState(() => Math.min(30, Math.max(1, Math.round(Number(params.get('rooms'))) || 1)));
  const [contact, setContact] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('ta-booking-contact') ?? 'null');
      if (saved && typeof saved === 'object') {
        return { name: saved.name ?? '', email: saved.email ?? '', phone: saved.phone ?? '' };
      }
    } catch { /* ignore */ }
    return { name: '', email: '', phone: '' };
  });
  const [paymentOption, setPaymentOption] = useState<'50%' | 'quote'>('50%');
  const [promoCode, setPromoCode] = useState('');
  const [specialRequests, setSpecialRequests] = useState('');
  const [reference, setReference] = useState<string>();
  const [budgetInput, setBudgetInput] = useState(() => localStorage.getItem('ta-booking-budget') ?? '');
  const [budget, setBudget] = useState<number | null>(() => {
    const saved = Number(localStorage.getItem('ta-booking-budget'));
    return saved > 0 ? saved : null;
  });
  const [budgetVisibleCount, setBudgetVisibleCount] = useState(HOTEL_BATCH_SIZE);
  const [budgetError, setBudgetError] = useState(false);
  const [hotelQuery, setHotelQuery] = useState('');
  const [quoteMode, setQuoteMode] = useState<'none' | 'help' | 'self'>('none');
  const [helpForm, setHelpForm] = useState({
    name: '',
    email: '',
    phone: '',
    budget: '',
    destination: '',
    tourCode: '',
    dates: '',
    people: '',
    kidsAges: '',
  });
  const [helpSending, setHelpSending] = useState(false);
  const [hotelPref, setHotelPref] = useState<'simple' | 'modern' | null>(null);
  // Website users choose the kind of hotel they want, just like the assisted quote.
  const [selfHotelPref, setSelfHotelPref] = useState<'simple' | 'modern' | null>(null);
  const [helpSent, setHelpSent] = useState(false);
  // Remember the traveller's contact details and budget across destinations/searches.
  useEffect(() => {
    try {
      localStorage.setItem('ta-booking-contact', JSON.stringify(contact));
    } catch { /* ignore */ }
  }, [contact]);
  useEffect(() => {
    try {
      localStorage.setItem('ta-booking-budget', budgetInput);
    } catch { /* ignore */ }
  }, [budgetInput]);

  const pickMode = isPickMode();
  const { isFeatured, featuredNames, toggle: togglePick } = useFeaturedHotels(destinationSlug);





  const destination = destinationSlug ? getCatalogueDestination(destinationSlug) : undefined;
  const destinationPackages = destination?.destinationId
    ? getPackagesByDestination(destination.destinationId)
    : [];
  const pkg = packages.find((p) => p.id === packageId);

  const initialStep: Step = !destination
    ? 'destination'
    : !pkg
      ? 'experience'
      : 'dates';
  const [step, setStep] = useState<Step>(initialStep);

  useEffect(() => {
    const anchor = document.getElementById('booking-steps');
    if (anchor) {
      anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [step]);


  const nights = useMemo(() => {
    if (oneDay) return 0;
    if (checkIn && checkOut) return Math.max(1, differenceInCalendarDays(checkOut, checkIn));
    return 2;
  }, [oneDay, checkIn, checkOut]);

  const childrenAges = useMemo(
    () => [
      ...Array.from({ length: infants }, () => 1),
      ...Array.from({ length: kids }, () => 8),
      ...Array.from({ length: teens }, () => 15),
    ],
    [infants, kids, teens],
  );

  const packagePricing = pkg ? calculatePackagePrice(pkg.id, { adults, childrenAges }) : null;
  const packageTotal = packagePricing?.total ?? 0;

  const destinationId = destination?.destinationId;
  const hotels = (destinationId ? getHotelsByDestination(destinationId) : [])
    // Generic placeholder names must never be shown to clients, in any destination.
    .filter((h) => !isGenericHotelName(h.name))
    .map((h) => {
      const stars = getDurbanHotelStars(h.name) ?? getUmhlangaHotelStars(h.name);
      return stars == null ? h : { ...h, rating: stars };
    });
  const hotelDisplayName = (hotel: (typeof hotels)[number]) => hotel.displayName ?? hotel.name;
  const tierMap = useMemo(() => classifyHotels(hotels), [hotels]);
  const totalGuests = adults + kids + teens;

  // Golden Mile (Durban beachfront) hotels are priced night-by-night from the
  // seasonal rate calendar. Those published rates are for standard 2-sleeper
  // rooms, so larger family units keep their own nightly rate.
  const stayRoomCost = (hotelName: string, hotelPerNight: number, capacity = 2) =>
    capacity > 2
      ? hotelPerNight * Math.max(1, nights)
      : getGoldenMileStayTotal(hotelName, checkIn, Math.max(1, nights), hotelPerNight);

  const hotelPrice = (hotelPerNight: number, capacity: number, hotelName = '') => {
    const roomCount = Math.max(rooms, Math.ceil(totalGuests / Math.max(1, capacity)));
    return stayRoomCost(hotelName, hotelPerNight, capacity) * Math.max(1, roomCount);
  };


  const roomsNeededFor = (capacity: number) =>
    Math.max(rooms, Math.ceil(totalGuests / Math.max(1, capacity)));

  const isHotelAvailable = (hotelName: string, capacity: number) => {
    if (!isAvailabilityTracked(hotelName)) return true;
    return getStayAvailability(checkIn, Math.max(1, nights), roomsNeededFor(capacity)).available;
  };

  // Guests per room drives which room capacities we show:
  // 2 guests / 1 room -> 2-sleepers; 4 guests / 1 room -> 4-sleepers;
  // 4 guests / 2 rooms -> 2-sleepers, quoted as 2 rooms.
  const perRoomGuests = Math.max(1, Math.ceil(totalGuests / Math.max(1, rooms)));
  const capacityMatched = (() => {
    const fitting = hotels.filter((h) => (h.capacity ?? 2) >= perRoomGuests);
    const exact = fitting.filter((h) => (h.capacity ?? 2) === perRoomGuests);
    return exact.length > 0 ? exact : fitting;
  })();

  const availableHotels = capacityMatched.filter((h) => isHotelAvailable(h.name, h.capacity ?? 2));
  // Only genuine date-driven sell-outs count here — rooms hidden because they don't
  // fit the group are not "sold out".
  const soldOutCount = capacityMatched.length - availableHotels.length;
  // Stays that comfortably fit the whole group in one unit show first (cheapest first),
  // smaller units that would need multiple rooms fall to the bottom.
  const visibleHotels = availableHotels
    .slice()
    .sort((a, b) => {
      const fits = (h: typeof a) => ((h.capacity ?? 2) >= Math.max(1, totalGuests) ? 0 : 1);
      return (
        fits(a) - fits(b) ||
        stayRoomCost(a.name, a.pricePerNight, a.capacity ?? 2) -
          stayRoomCost(b.name, b.pricePerNight, b.capacity ?? 2)
      );
    });


  // Holiday price for a stay = package price + accommodation for the whole stay.
  const holidayPriceFor = (hotel: (typeof visibleHotels)[number]) =>
    packageTotal + hotelPrice(hotel.pricePerNight, hotel.capacity ?? 2, hotel.name);

  // Stays the owner asked to always show last in the luxury showcase.
  const LAST_IN_LUXURY = ['silversands 2', 'windermere', 'the edward'];
  const isLastInLuxury = (name: string) => {
    const n = name.toLowerCase();
    return LAST_IN_LUXURY.some((k) => n.includes(k));
  };

  // Luxury showcase stays: the owner's hand-picked list when it exists,
  // otherwise fall back to the 5 most expensive stays in the destination.
  const handPicked = visibleHotels.filter((h) => featuredNames.includes(h.name));
  const aspirationalHotels =
    handPicked.length > 0
      ? handPicked
          .slice()
          .sort(
            (a, b) =>
              Number(isLastInLuxury(a.name)) - Number(isLastInLuxury(b.name)) ||
              holidayPriceFor(b) - holidayPriceFor(a),
          )
      : visibleHotels
          .slice()
          .sort((a, b) => holidayPriceFor(b) - holidayPriceFor(a))
          .slice(0, 5);


  // "Modern, good quality" = mid-range or luxury tier and (when known) 3 stars or more.
  // Shared by the assisted quote and the website (self-service) budget search.
  const isModernHotel = (h: (typeof visibleHotels)[number]) => {
    const tier = tierMap.get(h.id);
    if (tier !== 'mid-range' && tier !== 'luxury') return false;
    const stars = verifiedStars(h);
    return stars == null || stars >= 3;
  };

  const selfModernHotels = visibleHotels.filter(isModernHotel);
  const selfModernLowest =
    !oneDay && selfModernHotels.length ? Math.min(...selfModernHotels.map((h) => holidayPriceFor(h))) : 0;
  const selfModernLowestRounded = Math.round(selfModernLowest / 10) * 10;
  const selfModernTooLow =
    selfHotelPref === 'modern' && budget != null && selfModernLowestRounded > 0 && budget < selfModernLowestRounded;

  const query = hotelQuery.trim().toLowerCase();
  const budgetHotels =
    budget == null || !selfHotelPref || selfModernTooLow
      ? []
      : matchBudgetHotels(
          selfHotelPref === 'modern' ? selfModernHotels : visibleHotels,
          budget,
          holidayPriceFor,
        ).filter((h) => !query || h.name.toLowerCase().includes(query));
  const shownBudgetHotels = budgetHotels.slice(0, budgetVisibleCount);
  const nameValid = bookingNameSchema.safeParse(contact.name).success;
  const whatsAppValid = bookingWhatsAppSchema.safeParse(contact.phone).success;
  const applyBudget = () => {
    const parsed = bookingBudgetSchema.safeParse(budgetInput.replace(/[R\s,]/g, ''));
    if (!parsed.success) { setBudgetError(true); return; }
    setBudget(parsed.data);
    setBudgetError(false);
    setBudgetVisibleCount(HOTEL_BATCH_SIZE);
    setHotelQuery('');
    setHotelId(undefined);
    setQuotesOpen(false);
  };

  const selectedHotel = availableHotels.find((h) => h.id === hotelId);

  const scrollToBudget = () =>
    document
      .getElementById('holiday-budget-heading')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const detailsIncomplete = !nameValid || !whatsAppValid;

  const handleSelectHotel = (id: string) => {
    if (detailsIncomplete) {
      setBudgetError(true);
      scrollToBudget();
      document
        .getElementById('holiday-budget')
        ?.focus();
      return;
    }
    setHotelId(id);
    setQuotesOpen(true);
  };

  /** Complete holiday quote shown beneath each budget match immediately. */
  const renderHotelQuote = (hotel: (typeof hotels)[number]) => {
    const hotelTotal = hotelPrice(hotel.pricePerNight, hotel.capacity ?? 2, hotel.name);
    const grandTotal = packageTotal + hotelTotal + extrasTotal;
    const guests = Math.max(1, adults + childrenAges.length);
    const inclusions = [
      ...(hotel.includesBreakfast ? ['Daily Breakfast'] : []),
      ...(pkg?.activitiesIncluded ?? []),
      ...EXTRAS.filter((e) => selectedExtras.includes(e.id)).map((e) => e.label),
    ];
    return (
      <InlineHotelQuote
        key={`quote-${hotel.id}`}
        hotelName={hotelDisplayName(hotel)}
        roomType={hotel.roomType}
        destinationName={destination?.name ?? 'Your destination'}
        nights={Math.max(1, nights)}
        rooms={roomsNeededFor(hotel.capacity ?? 2)}
        guestsLabel={`${travellersLabel} · ${Math.max(1, nights)} night${Math.max(1, nights) === 1 ? '' : 's'}`}
        mealLabel={mealBasis(hotel) || undefined}
        total={grandTotal}
        perPerson={childrenAges.length === 0 ? grandTotal / guests : undefined}
        inclusions={inclusions}
        selected={hotelId === hotel.id}
        clientName={contact.name}
        clientPhone={contact.phone}
        clientEmail={contact.email}
        onRequestQuote={() => {
          setHotelId(hotel.id);
          goto('review');
        }}
      />
    );
  };


  useEffect(() => {
    if (hotelId && !availableHotels.some((h) => h.id === hotelId)) setHotelId(undefined);
  }, [hotelId, availableHotels]);

  // The cheapest total holiday (package + stay) for this group and these dates.
  const cheapestHotel = availableHotels.length
    ? availableHotels.reduce((best, h) => (holidayPriceFor(h) < holidayPriceFor(best) ? h : best))
    : undefined;

  // Open the cheapest stay for the guest when they reach the accommodation step.
  const autoPickKey = useRef('');
  useEffect(() => {
    if (step !== 'accommodation' || !cheapestHotel) return;
    const key = [destinationSlug, packageId, checkIn?.getTime(), checkOut?.getTime(), totalGuests, rooms].join('|');
    if (autoPickKey.current === key) return;
    autoPickKey.current = key;
    setHotelId(cheapestHotel.id);
  }, [step, cheapestHotel, destinationSlug, packageId, checkIn, checkOut, totalGuests, rooms]);

  // Remember trip details that arrived by link, so other destination pages show group prices too.
  useEffect(() => {
    if (initialTrip.fromUrl && !isTripComplete(getTripDetails()) && checkIn && checkOut) {
      saveTripDetails({ checkIn: toDateString(checkIn), checkOut: toDateString(checkOut), adults, childAges: childrenAges });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // If the guest changes their trip details here, keep the saved search in step.
  useEffect(() => {
    if (!editingTrip || oneDay || !checkIn || !checkOut || checkOut <= checkIn) return;
    saveTripDetails({ checkIn: toDateString(checkIn), checkOut: toDateString(checkOut), adults, childAges: childrenAges });
  }, [editingTrip, oneDay, checkIn, checkOut, adults, childrenAges]);

  const accommodationTotal =
    oneDay || !selectedHotel
      ? 0
      : hotelPrice(selectedHotel.pricePerNight, selectedHotel.capacity ?? 2, selectedHotel.name);

  const extrasTotal = EXTRAS.filter((e) => selectedExtras.includes(e.id)).reduce(
    (sum, e) => sum + e.price * adults,
    0,
  );

  const total = packageTotal + accommodationTotal + extrasTotal;

  const holidayInclusions = useMemo(() => {
    const items: string[] = [];
    if (!oneDay) {
      items.push(`${Math.max(1, nights)} night${Math.max(1, nights) === 1 ? '' : 's'} accommodation`);
      if (selectedHotel?.includesBreakfast) items.push('Daily Breakfast');
    }
    items.push(...(pkg?.activitiesIncluded ?? []));
    items.push(...EXTRAS.filter((e) => selectedExtras.includes(e.id)).map((e) => e.label));
    return items;
  }, [oneDay, nights, selectedHotel, pkg, selectedExtras]);

  const datesLabel = oneDay
    ? tourDate
      ? `${format(tourDate, 'd MMM yyyy')} (1 day experience)`
      : '1 day experience'
    : checkIn && checkOut
      ? `${format(checkIn, 'd MMM')} – ${format(checkOut, 'd MMM yyyy')} · ${nights} night${nights === 1 ? '' : 's'}`
      : `${nights} nights`;

  const travellersLabel = `${adults} adult${adults === 1 ? '' : 's'}${
    childrenAges.length ? `, ${childrenAges.length} children` : ''
  }`;

  const selectedRoomCount = selectedHotel
    ? roomsNeededFor(selectedHotel.capacity ?? 2)
    : Math.max(1, rooms);

  const selectedAccommodationCard =
    selectedHotel && !oneDay ? (
      <Card className="mb-6 overflow-hidden rounded-2xl border-border shadow-md">
        <div className="relative">
          <ResponsiveImage src={selectedHotel.image} alt={hotelDisplayName(selectedHotel)} ratio="wide" />
        </div>
        <CardContent className="p-5">
          <h3 className="font-display text-lg font-bold text-foreground">{hotelDisplayName(selectedHotel)}</h3>
          <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
            <MapPin className="h-3 w-3" /> {destination?.name ?? 'Your destination'}
          </p>
          {verifiedStars(selectedHotel) != null && (
            <div className="mt-2 flex items-center gap-0.5" aria-label={`${verifiedStars(selectedHotel)} star`}>
              {Array.from({ length: verifiedStars(selectedHotel) as number }).map((_, i) => (
                <Star key={i} className="h-3.5 w-3.5 fill-gold text-gold" />
              ))}
            </div>
          )}
          <div className="mt-3 space-y-1 text-sm text-muted-foreground">
            <p className="flex items-center gap-2">
              <BedDouble className="h-4 w-4 text-primary" />
              {selectedHotel.roomType || `${selectedHotel.capacity ?? 2}-sleeper room`}
            </p>
            {mealBasis(selectedHotel) && (
              <p className="flex items-center gap-2">
                <Utensils className="h-4 w-4 text-primary" />
                {mealBasis(selectedHotel)}
              </p>
            )}
          </div>
        </CardContent>
      </Card>
    ) : null;

  const helpFormBudget = Number(helpForm.budget.replace(/[^\d]/g, ''));
  // The lowest complete holiday we can offer for this selection (package + cheapest stay).
  // Only checked when the trip details are known, so we never reject on a guess.
  const lowestHolidayPrice = !tripLocked
    ? 0
    : oneDay
      ? packageTotal
      : cheapestHotel
        ? holidayPriceFor(cheapestHotel)
        : 0;
  const lowestHolidayRounded = Math.round(lowestHolidayPrice / 10) * 10;
  const helpBudgetTooLow =
    lowestHolidayRounded > 0 &&
    Number.isFinite(helpFormBudget) &&
    helpFormBudget > 0 &&
    helpFormBudget < lowestHolidayRounded;
    // Cheapest hotel that counts as "modern, good quality" for this group and dates.
  const modernHotels = visibleHotels.filter(isModernHotel);
  const modernLowest =
    tripLocked && !oneDay && modernHotels.length
      ? Math.min(...modernHotels.map((h) => holidayPriceFor(h)))
      : 0;
  const modernLowestRounded = Math.round(modernLowest / 10) * 10;
  const modernTooLow =
    hotelPref === 'modern' &&
    modernLowestRounded > 0 &&
    Number.isFinite(helpFormBudget) &&
    helpFormBudget > 0 &&
    helpFormBudget < modernLowestRounded;
  const helpFormIncomplete =
    !helpForm.name.trim() ||
    !/^\S+@\S+\.\S+$/.test(helpForm.email.trim()) ||
    !helpForm.phone.trim() ||
    !Number.isFinite(helpFormBudget) ||
    helpFormBudget <= 0 ||
      helpBudgetTooLow ||
    !hotelPref ||
    modernTooLow;
    
      

  // A new tour or new dates start a fresh assisted request.
  useEffect(() => {
    setHelpSent(false);
    setHotelPref(null);
    setSelfHotelPref(null);
  }, [pkg?.tourCode, checkIn?.getTime?.(), checkOut?.getTime?.(), tourDate?.getTime?.()]);  
  const submitHelpRequest = async () => {
    if (helpFormIncomplete) return;
    setHelpSending(true);
    try {
      await supabase.functions.invoke('send-quote-request', {
        body: {
          guestName: helpForm.name,
          guestEmail: helpForm.email,
          guestTel: helpForm.phone,
          destination: tripLocked ? destination?.name : helpForm.destination || destination?.name,
          packageNames: tripLocked ? pkg?.name : helpForm.tourCode || pkg?.name,
          checkIn: tripLocked ? datesLabel : helpForm.dates,
          adults: tripLocked ? travellersLabel : helpForm.people,
          childrenAges: tripLocked
            ? (getTripDetails().childAges.length === childrenAges.length
                ? getTripDetails().childAges
                : childrenAges
              ).join(', ')
            : helpForm.kidsAges,
          budget: helpFormBudget || undefined,
          bookingType: 'Assisted Quote Request',
          reference: `TA-H${Date.now().toString().slice(-6)}`,
        },
      });
      setHelpSent(true);
      //window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      console.error('Failed to send assisted quote request:', err);
      setHelpSent(true);
    } finally {
      setHelpSending(false);
    }
  };

  const submitBooking = async () => {
    const ref = `TA-${Date.now().toString().slice(-6)}`;
    setReference(ref);

    try {
      const { error } = await supabase.functions.invoke('send-quote-request', {
        body: {
          guestName: contact.name,
          guestEmail: contact.email,
          guestTel: contact.phone,
          destination: destination?.name,
          packageNames: pkg?.name ? [pkg.name] : undefined,
          checkIn: oneDay
            ? (tourDate ? format(tourDate, 'yyyy-MM-dd') : undefined)
            : (checkIn ? format(checkIn, 'yyyy-MM-dd') : undefined),
          checkOut: oneDay
            ? (tourDate ? format(tourDate, 'yyyy-MM-dd') : undefined)
            : (checkOut ? format(checkOut, 'yyyy-MM-dd') : undefined),
          adults,
          children: childrenAges.length,
          childrenAges: childrenAges.join(', '),
          rooms,
          budget: total,
          bookingType: 'Online Booking Request',
          paymentOption,
          promoCode,
          specialRequests,
          reference: ref,
          accommodation: selectedHotel?.name,
          totalAmount: total,
        },
      });
      if (error) throw error;
      // Successful submission only — fires the Google Ads conversion once per reference.
      trackBookingConversion(ref, total);
    } catch (err) {
      console.error('Failed to send booking notification:', err);
    }

    setStep('received');
  };

  // Before sending the guest to a destination page, make sure their trip details go with them.
  const rememberTripThenOpenDestination = (slug: string) => {
    if (!isTripComplete(getTripDetails()) && !oneDay && checkIn && checkOut && checkOut > checkIn) {
      saveTripDetails({
        checkIn: toDateString(checkIn),
        checkOut: toDateString(checkOut),
        adults,
        childAges: childrenAges,
      });
    }
    navigate(`/destinations/${slug}`);
  };

  // Dates and group known: package cards on the experience step show the group total.
  const experienceTrip = {
    checkIn: checkIn ? toDateString(checkIn) : undefined,
    checkOut: checkOut ? toDateString(checkOut) : undefined,
    adults,
    childAges: childrenAges,
  };
  const experienceTripReady = !oneDay && isTripComplete(experienceTrip);
  const experienceTripLabel = `${travellersLabel} · ${nights} night${nights === 1 ? '' : 's'}`;

  const tripSummary = (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Your trip</p>
        <p className="font-semibold text-foreground">{datesLabel}</p>
        <p className="text-sm text-muted-foreground">{travellersLabel}</p>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => setEditingTrip(true)}>
        Change
      </Button>
    </div>
  );

  const summary = (
    <>
      {selectedAccommodationCard}
      <BookingSummary
        destinationName={destination?.name ?? 'Your destination'}
        packageTitle={pkg?.name.replace(/^[A-Z]+\d*[A-Z]*\s*-\s*/, '')}
        dates={datesLabel}
        travellers={travellersLabel}
        accommodationName={oneDay ? 'Not needed for a 1 day experience' : selectedHotel ? hotelDisplayName(selectedHotel) : undefined}
        roomsLabel={
          oneDay
            ? undefined
            : `${selectedRoomCount} room${selectedRoomCount === 1 ? '' : 's'}`
        }
        packageTotal={packageTotal}
        accommodationTotal={accommodationTotal}
        extrasTotal={extrasTotal}
        childPriceOnRequest={packagePricing?.childPriceOnRequest}
        onConfirm={step === 'review' ? submitBooking : undefined}
        confirmLabel={paymentOption === 'quote' ? 'Request your quotation' : undefined}
        confirmDisabled={step === 'review' ? !contact.name || !contact.email || !contact.phone : false}
        onRequestFinalQuote={step === 'accommodation' ? () => goto('review') : undefined}
        requestFinalQuoteDisabled={step === 'accommodation' ? !selectedHotel : false}

      />
    </>
  );


  const goto = (next: Step) => setStep(next);

  const currentIndex = STEP_LABELS.findIndex((s) => s.id === step);

  return (
    <div className="min-h-screen bg-background">
      <SEO
        title="Plan & book your South African holiday | Travel Affordable"
        description="Choose your destination, experience and accommodation and see your complete holiday price before you book."
        canonical="/book"
      />
      <Header />
      <div className="h-16" />
      <DestinationImageMenu />

      <main className="container mx-auto px-4 pb-20 pt-24">
        {/* Progress */}
        {step !== 'received' && (
          <ol id="booking-steps" className="mb-8 flex scroll-mt-24 flex-wrap gap-2 text-xs font-medium">
            {STEP_LABELS.map((s, i) => (
              <li
                key={s.id}
                className={cn(
                  'rounded-full px-3 py-1.5',
                  i === currentIndex
                    ? 'bg-primary text-primary-foreground'
                    : i < currentIndex
                      ? 'bg-accent/15 text-accent'
                      : 'bg-muted text-muted-foreground',
                )}
              >
                {i + 1}. {s.label}
              </li>
            ))}
          </ol>
        )}

        {step === 'destination' && (
          <section>
            <h1 className="font-display text-3xl font-bold text-foreground">Where would you like to go?</h1>
            <p className="mt-2 text-muted-foreground">Choose your destination to begin.</p>
            <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {catalogueDestinations.map((d) => (
                <DestinationTile
                  key={d.slug}
                  destination={{ ...d, enquireOnly: false }}
                  onSelect={() => {
                    // Destinations with their own page open it, so the guest can still change their
                    // dates, adults and children in the search form there. Their details travel with them.
                    if (getDestinationPage(d.slug)) {
                      rememberTripThenOpenDestination(d.slug);
                      return;
                    }
                    setDestinationSlug(d.slug);
                    setPackageId('');
                    setHotelId(undefined);
                    goto('experience');
                  }}
                />

              ))}
            </div>
          </section>
        )}

        {step === 'experience' && destination && (
          <section>
            <Button variant="ghost" className="mb-4 -ml-2" onClick={() => goto('destination')}>
              <ArrowLeft className="mr-1 h-4 w-4" /> Back
            </Button>
            <h1 className="font-display text-3xl font-bold text-foreground">
              Choose your {destination.name} experience
            </h1>
            <p className="mt-2 text-muted-foreground">
              {experienceTripReady
                ? 'Prices shown are the cheapest total for your whole group and include the listed activities. Accommodation comes next.'
                : 'Package prices are per person and include the listed activities. Accommodation comes next.'}
            </p>
            {experienceTripReady && destinationPackages.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Your trip</p>
                  <p className="font-semibold text-foreground">{datesLabel}</p>
                  <p className="text-sm text-muted-foreground">{travellersLabel}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    // The search form on the destination page is where dates and group are changed.
                    if (getDestinationPage(destination.slug)) {
                      rememberTripThenOpenDestination(destination.slug);
                    } else {
                      setEditingTrip(true);
                      goto('dates');
                    }
                  }}
                >
                  Change dates or group
                </Button>
              </div>
            )}
            {destinationPackages.length === 0 ? (
              <div className="mt-8">
                <ErrorState
                  title={`${destination.name} packages are arranged personally`}
                  message="Tell us your dates and group size and our team will put a tailored quote together for you."
                  actionLabel="WhatsApp us"
                  onAction={() => window.open('https://wa.me/27796813869', '_blank')}
                />
              </div>
            ) : (
              <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                {destinationPackages.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="text-left"
                    onClick={() => {
                      setPackageId(p.id);
                      goto('dates');
                    }}
                  >
                    <ExperienceCard
                      pkg={p}
                      destinationName={destination.name}
                      destinationSlug={destination.slug}
                      fallbackImage={destination.image}
                      groupPrice={
                        experienceTripReady && destination.destinationId
                          ? getCheapestGroupPrice(p, destination.destinationId, experienceTrip, rooms)
                          : undefined
                      }
                      tripLabel={experienceTripReady ? experienceTripLabel : undefined}
                    />
                  </button>
                ))}
              </div>
            )}
            <Button variant="ghost" className="mt-8" onClick={() => goto('destination')}>
              <ArrowLeft className="mr-1 h-4 w-4" /> Change destination
            </Button>
          </section>
        )}

        {(step === 'dates' || step === 'travellers' || step === 'accommodation' || step === 'review') &&
          destination &&
          pkg && (
            <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
              <div>
                {step === 'dates' && (
                  <section>
                    <Button variant="ghost" className="mb-4 -ml-2" onClick={() => goto('experience')}>
                      <ArrowLeft className="mr-1 h-4 w-4" /> Back
                    </Button>
                    <Card className="mb-8 rounded-2xl border-primary/30">
                      <CardContent className="space-y-4 p-6">
                        <h2 className="font-display text-xl font-bold text-foreground">
                          How would you like to get your quote?
                        </h2>
                        <div className="grid gap-3 sm:grid-cols-2">
                          {[
                            { id: 'help' as const, label: 'I would like help to get a quote' },
                            { id: 'self' as const, label: 'I will use the website to get a quotation' },
                          ].map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setQuoteMode(opt.id)}
                              className={cn(
                                'rounded-xl border p-4 text-left text-sm font-medium transition-colors',
                                quoteMode === opt.id
                                  ? 'border-accent bg-accent/10 text-foreground'
                                  : 'border-border bg-card text-muted-foreground hover:bg-accent/5',
                              )}
                            >
                              <span className="flex items-center gap-2">
                                <span
                                  className={cn(
                                    'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                                    quoteMode === opt.id
                                      ? 'border-accent bg-accent'
                                      : 'border-muted-foreground',
                                  )}
                                >
                                  {quoteMode === opt.id && (
                                    <span className="block h-1.5 w-1.5 rounded-full bg-primary-foreground" />
                                  )}
                                </span>
                                {opt.label}
                              </span>
                            </button>
                          ))}
                        </div>

                        {quoteMode === 'help' && (
                          helpSent ? (
                            <p className="rounded-xl bg-muted p-4 text-sm font-medium text-foreground">
                              Thank you — we have your details and one of our consultants will send you a
                              quote shortly.
                            </p>
                                            ) : !tripLocked ? (
                  <div className="space-y-3 rounded-xl border border-border bg-muted p-4 text-sm text-foreground">
                    <p>
                      To get help with your quote, please go back and enter your travel dates and number of travellers on the packages page first.
                    </p>
                    <Button type="button" onClick={() => window.history.back()}>
                      Go back
                    </Button>
                    <Button type="button" variant="outline" onClick={() => { window.location.href = '/'; }}>
                      Choose a destination
                    </Button>
                  </div>
                          ) : (
                            <div className="space-y-4 border-t border-border pt-4">
                              <div className="grid gap-4 sm:grid-cols-2">
                                <div className="space-y-1.5">
                                  <Label htmlFor="help-name">Name *</Label>
                                  <Input
                                    id="help-name"
                                    value={helpForm.name}
                                    onChange={(e) => setHelpForm((f) => ({ ...f, name: e.target.value }))}
                                  />
                                </div>
                                <div className="space-y-1.5">
                                  <Label htmlFor="help-email">Email *</Label>
                                  <Input
                                    id="help-email"
                                    type="email"
                                    value={helpForm.email}
                                    onChange={(e) => setHelpForm((f) => ({ ...f, email: e.target.value }))}
                                  />
                                </div>
                                <div className="space-y-1.5">
                                  <Label htmlFor="help-phone">Tel *</Label>
                                  <Input
                                    id="help-phone"
                                    value={helpForm.phone}
                                    onChange={(e) => setHelpForm((f) => ({ ...f, phone: e.target.value }))}
                                  />
                                </div>
                                <div className="space-y-1.5">
                                  <Label htmlFor="help-budget" className="text-destructive">
                                    Budget *
                                  </Label>
                                  <Input
                                    id="help-budget"
                                    inputMode="numeric"
                                    placeholder="e.g. R2,000"
                                    value={helpForm.budget}
                                    onChange={(e) => setHelpForm((f) => ({ ...f, budget: e.target.value }))}
                                    aria-invalid={helpBudgetTooLow}
                                  />
                                  {helpBudgetTooLow && (
                                    <p className="text-sm text-destructive">
                                      That budget is too low for this holiday. The lowest price for your group
                                      and dates is R{lowestHolidayRounded.toLocaleString('en-ZA')}. Please enter
                                      R{lowestHolidayRounded.toLocaleString('en-ZA')} or more.
                                    </p>
                                  )}
                                </div>
                                                {Number.isFinite(helpFormBudget) && helpFormBudget > 0 && !helpBudgetTooLow && (
                  <div className="space-y-2">
                    <Label>What kind of hotel would you like?</Label> 
                                         
                                                <p className="hidden">DEBUG tripLocked: {String(tripLocked)} · lowest overall R{lowestHolidayRounded} · lowest modern R{modernLowestRounded} · modern hotels: {modernHotels.length} of {visibleHotels.length} · pref: {String(hotelPref)} · budget: {String(helpFormBudget)}</p>            
                                        
                    <Button
                      type="button"
                      variant={hotelPref === 'simple' ? 'default' : 'outline'}
                      className="h-auto w-full justify-start whitespace-normal py-3 text-left"
                      onClick={() => setHotelPref('simple')}
                    >
                      1. I want a simple, clean, low-cost hotel that fits my budget
                    </Button>
                    <Button
                      type="button"
                      variant={hotelPref === 'modern' ? 'default' : 'outline'}
                      className="h-auto w-full justify-start whitespace-normal py-3 text-left"
                      onClick={() => setHotelPref('modern')}
                    >
                      2. I want a modern, good-quality luxury hotel
                    </Button>
                    {modernTooLow && (
                      <div className="space-y-2 rounded-md border border-destructive/40 p-3 text-sm text-destructive">
                        <p>
                          For a modern, good-quality hotel the lowest price for your group and dates is R{modernLowestRounded.toLocaleString('en-ZA')}. Please enter R{modernLowestRounded.toLocaleString('en-ZA')} or more.
                        </p>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setHelpForm((f) => ({ ...f, budget: String(modernLowestRounded) }))}
                        >
                          Use R{modernLowestRounded.toLocaleString('en-ZA')}
                        </Button>
                      </div>
                    )}
                  </div>
                )}
                                {!tripLocked && (
                                  <>
                                <div className="space-y-1.5">
                                  <Label htmlFor="help-destination">Destination</Label>
                                  <Input
                                    id="help-destination"
                                    placeholder={destination?.name ?? 'e.g. Durban'}
                                    value={helpForm.destination}
                                    onChange={(e) =>
                                      setHelpForm((f) => ({ ...f, destination: e.target.value }))
                                    }
                                  />
                                </div>
                                <div className="space-y-1.5">
                                  <Label htmlFor="help-tourcode">Tour code</Label>
                                  <Input
                                    id="help-tourcode"
                                    placeholder="e.g. DUR9"
                                    value={helpForm.tourCode}
                                    onChange={(e) => setHelpForm((f) => ({ ...f, tourCode: e.target.value }))}
                                  />
                                </div>
                                <div className="space-y-1.5">
                                  <Label htmlFor="help-dates">Dates of travel</Label>
                                  <Input
                                    id="help-dates"
                                    placeholder="e.g. 12 - 14 Dec 2026"
                                    value={helpForm.dates}
                                    onChange={(e) => setHelpForm((f) => ({ ...f, dates: e.target.value }))}
                                  />
                                </div>
                                <div className="space-y-1.5">
                                  <Label htmlFor="help-people">Number of people</Label>
                                  <Input
                                    id="help-people"
                                    placeholder="e.g. 2 adults, 2 kids"
                                    value={helpForm.people}
                                    onChange={(e) => setHelpForm((f) => ({ ...f, people: e.target.value }))}
                                  />
                                </div>
                                <div className="space-y-1.5">
                                  <Label htmlFor="help-kids">Ages of the kids</Label>
                                  <Input
                                    id="help-kids"
                                    placeholder="e.g. 5 and 11"
                                    value={helpForm.kidsAges}
                                    onChange={(e) => setHelpForm((f) => ({ ...f, kidsAges: e.target.value }))}
                                  />
                                </div>
                                  </>
                                )}
                              </div>
                              <Button
                                size="lg"
                                className="w-full sm:w-auto"
                                disabled={helpFormIncomplete || helpSending}
                                onClick={submitHelpRequest}
                              >
                                {helpSending ? 'Sending…' : 'Send me a quote'}
                              </Button>
                            </div>
                          )
                        )}
                      </CardContent>
                    </Card>

                    {tripLocked ? (
                      <>
                        <h1 className="font-display text-3xl font-bold text-foreground">Your trip</h1>
                        <div className="mt-4">{tripSummary}</div>
                      </>
                    ) : (
                      <>
                    <h1 className="font-display text-3xl font-bold text-foreground">Your dates of travel</h1>
                    <label className="mt-6 flex cursor-pointer items-center gap-2 text-sm">
                      <Checkbox checked={oneDay} onCheckedChange={(v) => setOneDay(Boolean(v))} />
                      I'd like to do this experience for 1 day
                    </label>

                    <div className="mt-6 grid gap-4 sm:grid-cols-2">
                      {oneDay ? (
                        <div className="space-y-1.5">
                          <Label>Tour date</Label>
                          <Popover open={tourDateOpen} onOpenChange={setTourDateOpen}>
                            <PopoverTrigger asChild>
                              <Button variant="outline" className="h-12 w-full justify-start font-normal">
                                <CalendarIcon className="mr-2 h-4 w-4 text-primary" />
                                {tourDate ? format(tourDate, 'd MMM yyyy') : 'Select your day'}
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0">
                              <Calendar
                                mode="single"
                                selected={tourDate}
                                defaultMonth={tourDate}
                                onSelect={(d) => {
                                  setTourDate(d);
                                  if (d) setTourDateOpen(false);
                                }}
                                initialFocus
                                className="pointer-events-auto"
                              />
                            </PopoverContent>
                          </Popover>
                        </div>
                      ) : (
                        <>
                          <div className="space-y-1.5">
                            <Label>Check-in</Label>
                            <Popover open={checkInOpen} onOpenChange={setCheckInOpen}>
                              <PopoverTrigger asChild>
                                <Button variant="outline" className="h-12 w-full justify-start font-normal">
                                  <CalendarIcon className="mr-2 h-4 w-4 text-primary" />
                                  {checkIn ? format(checkIn, 'd MMM yyyy') : 'Add date'}
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent className="w-auto p-0">
                                <Calendar
                                  mode="single"
                                  selected={checkIn}
                                  defaultMonth={checkIn}
                                  onSelect={(d) => {
                                    setCheckIn(d);
                                    if (d) {
                                      if (!checkOut || checkOut <= d) setCheckOut(addDays(d, 1));
                                      setCheckInOpen(false);
                                    }
                                  }}
                                  initialFocus
                                  className="pointer-events-auto"
                                />
                              </PopoverContent>
                            </Popover>
                          </div>
                          <div className="space-y-1.5">
                            <Label>Check-out</Label>
                            <Popover open={checkOutOpen} onOpenChange={setCheckOutOpen}>
                              <PopoverTrigger asChild>
                                <Button variant="outline" className="h-12 w-full justify-start font-normal">
                                  <CalendarIcon className="mr-2 h-4 w-4 text-primary" />
                                  {checkOut ? format(checkOut, 'd MMM yyyy') : 'Add date'}
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent className="w-auto p-0">
                                <Calendar
                                  mode="single"
                                  selected={checkOut}
                                  defaultMonth={checkOut ?? (checkIn ? addDays(checkIn, 1) : undefined)}
                                  
                                  onSelect={(d) => {
                                    setCheckOut(d);
                                    if (d) setCheckOutOpen(false);
                                  }}
                                  disabled={checkIn ? { before: addDays(checkIn, 1) } : undefined}
                                  initialFocus
                                  className="pointer-events-auto"
                                />
                              </PopoverContent>
                            </Popover>
                          </div>
                        </>
                      )}
                    </div>

                      </>
                    )}

                    <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-end">
                      <Button variant="ghost" onClick={() => goto('experience')}>
                        <ArrowLeft className="mr-1 h-4 w-4" /> Back
                      </Button>
                      <div className="flex-1 space-y-2">
                        <Label htmlFor="dates-name">please provide your name to continue</Label>
                        <Input id="dates-name" required autoComplete="name" maxLength={100}
                          value={contact.name} onChange={(e) => setContact((c) => ({ ...c, name: e.target.value }))} />
                      </div>
                      <Button disabled={!nameValid} onClick={() => { if (nameValid) goto('travellers'); }}>
                        Continue <ArrowRight className="ml-1 h-4 w-4" />
                      </Button>
                    </div>

                  </section>
                )}

                {step === 'travellers' && (
                  <section>
                    <Button variant="ghost" className="mb-4 -ml-2" onClick={() => goto('dates')}>
                      <ArrowLeft className="mr-1 h-4 w-4" /> Back
                    </Button>
                    {tripLocked ? (
                      <>
                        <h1 className="font-display text-3xl font-bold text-foreground">Your travel group</h1>
                        <div className="mt-4">{tripSummary}</div>
                      </>
                    ) : (
                      <>
                        <h1 className="font-display text-3xl font-bold text-foreground">How many in your travel group</h1>
                        <p className="mt-2 text-muted-foreground">
                          Children under 3 travel free on the experience.
                        </p>
                      </>
                    )}
                    <div className="mt-6 space-y-4">
                      {[
                        { label: 'Adults', value: adults, set: setAdults, min: 1 },
                        { label: 'Children 0–2 (free)', value: infants, set: setInfants, min: 0 },
                        { label: 'Children 3–12', value: kids, set: setKids, min: 0 },
                        { label: 'Children 13–17', value: teens, set: setTeens, min: 0 },
                        { label: 'How many rooms', value: rooms, set: setRooms, min: 1 },
                      ]
                        .filter((row) => !tripLocked || row.label === 'How many rooms')
                        .map((row) => (
                        <div
                          key={row.label}
                          className="flex items-center justify-between rounded-xl border border-border bg-card p-4"
                        >
                          <span className="flex items-center gap-2 text-sm font-medium">
                            <Users className="h-4 w-4 text-primary" /> {row.label}
                          </span>
                          <div className="flex items-center gap-3">
                            <Button
                              size="icon"
                              variant="outline"
                              className="h-9 w-9"
                              onClick={() => row.set(Math.max(row.min, row.value - 1))}
                            >
                              –
                            </Button>
                            <span className="w-6 text-center font-semibold">{row.value}</span>
                            <Button
                              size="icon"
                              variant="outline"
                              className="h-9 w-9"
                              onClick={() => row.set(Math.min(30, row.value + 1))}
                            >
                              +
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-end">
                      <Button variant="ghost" onClick={() => goto('dates')}>
                        <ArrowLeft className="mr-1 h-4 w-4" /> Back
                      </Button>
                      <div className="flex-1 space-y-2">
                        <Label htmlFor="travellers-whatsapp">please provide your WhatsApp number to continue</Label>
                        <Input id="travellers-whatsapp" required type="tel" autoComplete="tel" maxLength={20}
                          value={contact.phone} onChange={(e) => setContact((c) => ({ ...c, phone: e.target.value }))} />
                      </div>
                      <Button disabled={!whatsAppValid} onClick={() => { if (whatsAppValid) goto(oneDay ? 'review' : 'accommodation'); }}>
                        Continue <ArrowRight className="ml-1 h-4 w-4" />
                      </Button>
                    </div>
                  </section>
                )}

                {step === 'accommodation' && (
                  <section>
                    <Button variant="ghost" className="mb-4 -ml-2" onClick={() => goto('travellers')}>
                      <ArrowLeft className="mr-1 h-4 w-4" /> Back
                    </Button>
                    <h1 className="font-display text-3xl font-bold text-foreground">
                      Choose your hotel
                    </h1>
                    <p className="mt-2 text-muted-foreground">
                      {nights} night{nights === 1 ? '' : 's'} in {destination.name}. Your package price stays
                      the same — accommodation is added to it.
                    </p>
                    {soldOutCount > 0 && (
                      <p className="mt-2 text-sm font-medium text-destructive">
                        {soldOutCount} {soldOutCount === 1 ? 'stay is' : 'stays are'} sold out for your selected
                        dates and have been hidden. Change your dates to see more options.
                      </p>
                    )}

                    {cheapestHotel && (
                      <div className="mt-6">
                        <h2 className="font-display text-xl font-bold text-foreground">Your cheapest option</h2>
                        <p className="mt-1 text-sm text-muted-foreground">
                          The lowest total price for your group and dates. Keep it, or enter your budget below to
                          see better accommodation.
                        </p>
                        <div className="mt-4 grid gap-6 md:grid-cols-2">
                          <AccommodationCard
                            hotel={cheapestHotel}
                            tier={tierMap.get(cheapestHotel.id) ?? 'standard'}
                            destinationName={destination.name}
                            nights={Math.max(1, nights)}
                            rooms={roomsNeededFor(cheapestHotel.capacity ?? 2)}
                            price={hotelPrice(cheapestHotel.pricePerNight, cheapestHotel.capacity ?? 2, cheapestHotel.name)}
                            selected={hotelId === cheapestHotel.id}
                            onSelect={(id) => handleSelectHotel(id)}
                          />
                          {renderHotelQuote(cheapestHotel)}
                        </div>
                      </div>
                    )}

                    <Card id="holiday-budget-heading" className="mt-6 scroll-mt-28 rounded-2xl border-primary/30">
                      <CardContent className="space-y-3 p-6">
                        <Label htmlFor="holiday-budget" className="block text-base font-semibold text-destructive">
                          Would you like better accommodation? Enter your total budget for the whole group.
                        </Label>
                        <p className="text-sm font-medium text-foreground">
                          Tell us your total budget for the whole stay and we'll show the stays that fit.
                        </p>
                        <div className="flex flex-col gap-3 sm:flex-row">
                          <Input
                            id="holiday-budget"
                            maxLength={12}
                            inputMode="numeric"
                            placeholder="e.g. R 8 000"
                            value={budgetInput}
                            onChange={(e) => setBudgetInput(e.target.value)}
                            className="sm:max-w-xs"
                          />
                          <Button
                            onClick={applyBudget}
                          >
                            Show stays within my budget
                          </Button>
                        </div>
                        {budgetError && (
                          <p className="text-sm font-semibold text-destructive">
                            Please provide a valid holiday budget to proceed.
                          </p>
                        )}
                        {budget != null && (
                          <p className="text-sm font-medium text-foreground">
                            Showing stays from R{Math.max(0, budget - 1000).toLocaleString('en-ZA')} to R{(budget + 1000).toLocaleString('en-ZA')} for your whole group.
                          </p>
                        )}
                        {budget != null && (
                          <div className="space-y-2 border-t border-border pt-4">
                            <Label>What kind of hotel would you like?</Label>
                            <Button
                              type="button"
                              variant={selfHotelPref === 'simple' ? 'default' : 'outline'}
                              className="h-auto w-full justify-start whitespace-normal py-3 text-left"
                              onClick={() => { setSelfHotelPref('simple'); setBudgetVisibleCount(HOTEL_BATCH_SIZE); }}
                            >
                              1. I want a simple, clean, low-cost hotel that fits my budget
                            </Button>
                            <Button
                              type="button"
                              variant={selfHotelPref === 'modern' ? 'default' : 'outline'}
                              className="h-auto w-full justify-start whitespace-normal py-3 text-left"
                              onClick={() => { setSelfHotelPref('modern'); setBudgetVisibleCount(HOTEL_BATCH_SIZE); }}
                            >
                              2. I want a modern, good-quality luxury hotel
                            </Button>
                            {selfModernTooLow && (
                              <div className="space-y-2 rounded-md border border-destructive/40 p-3 text-sm text-destructive">
                                <p>
                                  For a modern, good-quality hotel the lowest price for your group and dates is R{selfModernLowestRounded.toLocaleString('en-ZA')}. Please enter R{selfModernLowestRounded.toLocaleString('en-ZA')} or more.
                                </p>
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => {
                                    setBudgetInput(String(selfModernLowestRounded));
                                    setBudget(selfModernLowestRounded);
                                    setBudgetError(false);
                                    setBudgetVisibleCount(HOTEL_BATCH_SIZE);
                                    setHotelQuery('');
                                    setHotelId(undefined);
                                    setQuotesOpen(false);
                                  }}
                                >
                                  Use R{selfModernLowestRounded.toLocaleString('en-ZA')}
                                </Button>
                              </div>
                            )}
                            {selfHotelPref === 'modern' && !selfModernTooLow && selfModernHotels.length === 0 && (
                              <p className="text-sm text-muted-foreground">
                                We don't have a modern, good-quality hotel listed for these dates yet. Choose option 1, or contact us and we'll source one for you.
                              </p>
                            )}
                          </div>
                        )}

                      </CardContent>
                    </Card>

                    {visibleHotels.length === 0 ? (
                      <div className="mt-8">
                        <ErrorState
                          title="No stays match that category yet"
                          message="Try another category, or contact us and we'll source the right property for you."
                          actionLabel="Back to travellers"
                          onAction={() => goto('travellers')}
                        />
                      </div>
                    ) : (
                      <>
                        {budget != null && selfHotelPref && !selfModernTooLow && (
                          <div className="mt-8">
                            <h2 className="font-display text-xl font-bold text-foreground">
                              Stays within your budget
                            </h2>
                            <div className="mt-3 max-w-md">
                              <Label htmlFor="hotel-search" className="text-sm text-muted-foreground">
                                Looking for a specific hotel within your budget? Search by name.
                              </Label>
                              <Input
                                id="hotel-search"
                                className="mt-2"
                                placeholder="e.g. Suncoast Hotel"
                                value={hotelQuery}
                                maxLength={100}
                                onChange={(e) => { setHotelQuery(e.target.value); setBudgetVisibleCount(HOTEL_BATCH_SIZE); }}
                              />
                            </div>
                            {shownBudgetHotels.length === 0 ? (
                              <p className="mt-3 text-sm text-muted-foreground">
                                {query
                                  ? `No stays match "${hotelQuery.trim()}" — try a different name or clear the search.`
                                  : "No stays match that budget yet — the inspiring options below show what's possible, or adjust your budget above."}
                              </p>

                            ) : (
                              <div className="mt-6 grid gap-6 md:grid-cols-2">
                                {shownBudgetHotels.map((hotel) => (
                                  <Fragment key={hotel.id}>
                                    <AccommodationCard
                                      hotel={hotel}
                                      tier={tierMap.get(hotel.id) ?? 'standard'}
                                      destinationName={destination.name}
                                      nights={Math.max(1, nights)}
                                      rooms={roomsNeededFor(hotel.capacity ?? 2)}
                                      price={hotelPrice(hotel.pricePerNight, hotel.capacity ?? 2, hotel.name)}
                                      selected={hotelId === hotel.id}
                                      onSelect={(id) => handleSelectHotel(id)}
                                    />
                                    {renderHotelQuote(hotel)}
                                  </Fragment>
                                ))}

                              </div>

                            )}
                            {budgetHotels.length > shownBudgetHotels.length && (
                              <Button
                                variant="outline"
                                className="mt-8 h-auto min-h-16 w-full whitespace-normal border-gold bg-gold px-6 py-5 text-xl font-bold text-navy hover:bg-gold/90 hover:text-navy"
                                onClick={() => setBudgetVisibleCount((c) => c + HOTEL_BATCH_SIZE)}
                              >
                                Click to view more hotels within budget
                              </Button>
                            )}
                            {!query && budgetHotels.length <= shownBudgetHotels.length && (
                              <div className="mt-8 space-y-3">
                                <Label htmlFor="increase-budget" className="text-lg font-bold">Increase your budget to see more options</Label>
                                <div className="flex flex-col gap-3 sm:flex-row">
                                  <Input id="increase-budget" inputMode="numeric" maxLength={12} placeholder="Your new holiday budget"
                                    value={budgetInput} onChange={(e) => setBudgetInput(e.target.value)} />
                                  <Button onClick={applyBudget}>Show stays within my budget</Button>
                                </div>
                                {budgetError && <p className="text-sm text-destructive">Please provide a valid holiday budget.</p>}
                              </div>
                            )}
                          </div>
                        )}

                        {budget != null && <div className="mt-44">
                          <h2 className="font-display text-3xl md:text-4xl font-bold text-yellow-400">
                            Featured Stays - See what's possible
                          </h2>

                          <p className="mt-2 text-sm text-muted-foreground">
                            {`Our featured stays in ${destination.name}.`}
                          </p>
                          <div className="mt-6 grid gap-6 md:grid-cols-2">
                            {aspirationalHotels.map((hotel) => (
                              <Fragment key={hotel.id}>
                                <AccommodationCard
                                  hotel={hotel}
                                  tier={tierMap.get(hotel.id) ?? 'standard'}
                                  destinationName={destination.name}
                                  nights={Math.max(1, nights)}
                                  rooms={roomsNeededFor(hotel.capacity ?? 2)}
                                  price={hotelPrice(hotel.pricePerNight, hotel.capacity ?? 2, hotel.name)}
                                  selected={hotelId === hotel.id}
                                  onSelect={(id) => handleSelectHotel(id)}
                                  pickable={pickMode}
                                  picked={isFeatured(hotel.name)}
                                  onTogglePick={togglePick}
                                />
                                {quotesOpen && renderHotelQuote(hotel)}
                              </Fragment>

                            ))}
                          </div>
                        </div>}


                        {pickMode && (
                          <div className="mt-24 rounded-2xl border-2 border-dashed border-yellow-400 p-4">
                            <h2 className="font-display text-2xl font-bold text-foreground">
                              Pick the featured stays for {destination.name} (only you can see this)
                            </h2>
                            <p className="mt-2 text-sm text-muted-foreground">
                              Tap the circle on the top right of any photo to add or remove it from the
                              featured luxury stays shown to visitors. {featuredNames.length} picked so far.
                            </p>
                            <div className="mt-6 grid gap-6 md:grid-cols-2">
                              {visibleHotels.map((hotel) => (
                                <AccommodationCard
                                  key={`pick-${hotel.id}`}
                                  hotel={hotel}
                                  tier={tierMap.get(hotel.id) ?? 'standard'}
                                  destinationName={destination.name}
                                  nights={Math.max(1, nights)}
                                  rooms={roomsNeededFor(hotel.capacity ?? 2)}
                                  price={hotelPrice(hotel.pricePerNight, hotel.capacity ?? 2, hotel.name)}
                                  selected={hotelId === hotel.id}
                                  onSelect={(id) => handleSelectHotel(id)}
                                  pickable
                                  picked={isFeatured(hotel.name)}
                                  onTogglePick={togglePick}
                                />
                              ))}
                            </div>
                          </div>
                        )}

                      </>
                    )}

                    <Button variant="ghost" className="mt-8" onClick={() => goto('travellers')}>
                      <ArrowLeft className="mr-1 h-4 w-4" /> Back
                    </Button>
                  </section>
                )}




                {step === 'review' && (
                  <section>
                    <Button variant="ghost" className="mb-4 -ml-2" onClick={() => goto('accommodation')}>
                      <ArrowLeft className="mr-1 h-4 w-4" /> Back
                    </Button>
                    <h1 className="font-display text-3xl font-bold text-foreground">My Holiday</h1>
                    <div className="mt-6">
                      <h2 className="font-display text-xl font-bold text-foreground">
                        What my holiday includes
                      </h2>
                      <ul className="mt-4 space-y-2 rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">
                        {holidayInclusions.map((item) => (
                          <li key={item} className="flex gap-2">
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <Card className="mt-8 rounded-2xl">
                      <CardContent className="space-y-4 p-6">
                        <h2 className="font-display text-xl font-bold text-foreground">Payment preference</h2>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <button
                            type="button"
                            onClick={() => setPaymentOption('50%')}
                            className={cn(
                              'rounded-xl border p-4 text-left text-sm font-medium transition-colors',
                              paymentOption === '50%'
                                ? 'border-accent bg-accent/10 text-foreground'
                                : 'border-border bg-card text-muted-foreground hover:bg-accent/5',
                            )}
                          >
                            <span className="flex items-center gap-2">
                              <span
                                className={cn(
                                  'flex h-4 w-4 items-center justify-center rounded-full border',
                                  paymentOption === '50%'
                                    ? 'border-accent bg-accent'
                                    : 'border-muted-foreground',
                                )}
                              >
                                {paymentOption === '50%' && (
                                  <span className="block h-1.5 w-1.5 rounded-full bg-primary-foreground" />
                                )}
                              </span>
                              I'd like to secure my booking
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPaymentOption('quote')}
                            className={cn(
                              'rounded-xl border p-4 text-left text-sm font-medium transition-colors',
                              paymentOption === 'quote'
                                ? 'border-accent bg-accent/10 text-foreground'
                                : 'border-border bg-card text-muted-foreground hover:bg-accent/5',
                            )}
                          >
                            <span className="flex items-center gap-2">
                              <span
                                className={cn(
                                  'flex h-4 w-4 items-center justify-center rounded-full border',
                                  paymentOption === 'quote'
                                    ? 'border-accent bg-accent'
                                    : 'border-muted-foreground',
                                )}
                              >
                                {paymentOption === 'quote' && (
                                  <span className="block h-1.5 w-1.5 rounded-full bg-primary-foreground" />
                                )}
                              </span>
                              Please send me this quote
                            </span>
                          </button>
                        </div>
                        {paymentOption === 'quote' ? (
                          <p className="text-sm text-muted-foreground">
                            We'll send you a detailed quotation for this holiday — no payment required now.
                          </p>
                        ) : (
                          <>
                            <p className="text-sm text-muted-foreground">
                              You won't be charged any amount now, we will send you a limited time payment link
                              to secure booking.
                            </p>
                            <div className="flex items-center justify-between border-t border-border pt-4 text-sm">
                              <span className="text-muted-foreground">Amount on payment link</span>
                              <span className="font-display text-lg font-bold text-sunset">
                                R {Math.round(total * 0.5).toLocaleString('en-ZA')}
                              </span>
                            </div>
                          </>
                        )}
                      </CardContent>
                    </Card>

                    <Card className="mt-8 rounded-2xl">
                      <CardContent className="space-y-4 p-6">
                        <h2 className="font-display text-xl font-bold text-foreground">Your details</h2>
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div className="space-y-1.5">
                            <Label htmlFor="name">Full name</Label>
                            <Input
                              id="name"
                              value={contact.name}
                              maxLength={100}
                              onChange={(e) => setContact({ ...contact, name: e.target.value })}
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor="email">Email</Label>
                            <Input
                              id="email"
                              type="email"
                              value={contact.email}
                              maxLength={255}
                              onChange={(e) => setContact({ ...contact, email: e.target.value })}
                            />
                          </div>
                          <div className="space-y-1.5 sm:col-span-2">
                            <Label htmlFor="phone">Mobile number</Label>
                            <Input
                              id="phone"
                              type="tel"
                              value={contact.phone}
                              maxLength={20}
                              onChange={(e) => setContact({ ...contact, phone: e.target.value })}
                            />
                          </div>
                          <div className="space-y-1.5 sm:col-span-2">
                            <Label htmlFor="promo">Promo / discount code</Label>
                            <Input
                              id="promo"
                              value={promoCode}
                              maxLength={50}
                              placeholder="Enter code if you have one"
                              onChange={(e) => setPromoCode(e.target.value)}
                            />
                          </div>
                          <div className="space-y-1.5 sm:col-span-2">
                            <Label htmlFor="requests">Special requests</Label>
                            <Input
                              id="requests"
                              value={specialRequests}
                              maxLength={500}
                              placeholder="Dietary requirements, accessibility needs, celebrations, etc."
                              onChange={(e) => setSpecialRequests(e.target.value)}
                            />
                          </div>
                        </div>
                        <p className="text-center text-xs text-muted-foreground">
                          You'll receive a booking reference immediately. Your booking is confirmed once your
                          accommodation is secured.
                        </p>
                      </CardContent>
                    </Card>

                    <Button variant="ghost" className="mt-6" onClick={() => goto(oneDay ? 'travellers' : 'accommodation')}>
                      <ArrowLeft className="mr-1 h-4 w-4" /> Back
                    </Button>
                  </section>
                )}
              </div>

              <aside
                className={cn(
                  'lg:sticky lg:top-20 lg:self-start lg:pb-4 lg:block',
                  step === 'accommodation' && 'hidden',
                )}
              >

                {summary}
              </aside>
            </div>
          )}

        {step === 'received' && (
          <section className="mx-auto max-w-2xl text-center">
            <CheckCircle2 className="mx-auto h-14 w-14 text-accent" />
            <h1 className="mt-4 font-display text-3xl font-bold text-foreground">Booking Received</h1>
            <p className="mt-3 text-muted-foreground">
              Thank you {contact.name.split(' ')[0]}! Your reference is{' '}
              <span className="font-semibold text-foreground">{reference}</span>. We're processing your
              booking now and securing your accommodation.
            </p>
            <div className="mt-8 space-y-3 text-left">
              <div className="flex items-start gap-3 rounded-2xl border border-border bg-card p-4">
                <CheckCircle2 className="mt-0.5 h-5 w-5 text-accent" />
                <div>
                  <p className="font-semibold text-foreground">Booking Received</p>
                  <p className="text-sm text-muted-foreground">
                    We have your holiday details and travellers.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-2xl border border-dashed border-border bg-muted/40 p-4">
                <Clock className="mt-0.5 h-5 w-5 text-muted-foreground" />
                <div>
                  <p className="font-semibold text-foreground">Booking Confirmed</p>
                  <p className="text-sm text-muted-foreground">
                    As soon as your chosen accommodation is secured to your specifications, we'll email your
                    confirmation with your full itinerary and hotel details.
                  </p>
                </div>
              </div>
            </div>
            <div className="mt-8">{summary}</div>
            <Button asChild className="mt-8">
              <Link to="/">Back to home</Link>
            </Button>
          </section>
        )}
      </main>

      <Footer />
    </div>
  );
}
