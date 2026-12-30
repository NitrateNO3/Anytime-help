export type CategoryPreset = {
  booking: string;
  bookingPlural: string;
  service: string;
  servicePlural: string;
  customer: string;
  customerPlural: string;
  icon: string;
};

export const BUSINESS_CATEGORIES = [
  'Salon',
  'Hospital',
  'Clinic',
  'Gym',
  'Repair',
  'Grocery',
  'Pharmacy',
  'Restaurant',
  'Laundry',
  'Services',
] as const;

export const DAYS_OF_WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const SLOT_DURATIONS = [15, 30, 45, 60] as const;

const PRESET_MAP: Record<string, CategoryPreset> = {
  hospital: {
    booking: 'Appointment',
    bookingPlural: 'Appointments',
    service: 'Department',
    servicePlural: 'Departments',
    customer: 'Patient',
    customerPlural: 'Patients',
    icon: 'medkit',
  },
  clinic: {
    booking: 'Appointment',
    bookingPlural: 'Appointments',
    service: 'Consultation',
    servicePlural: 'Consultations',
    customer: 'Patient',
    customerPlural: 'Patients',
    icon: 'medkit',
  },
  salon: {
    booking: 'Booking',
    bookingPlural: 'Bookings',
    service: 'Service',
    servicePlural: 'Services',
    customer: 'Client',
    customerPlural: 'Clients',
    icon: 'cut',
  },
  spa: {
    booking: 'Booking',
    bookingPlural: 'Bookings',
    service: 'Service',
    servicePlural: 'Services',
    customer: 'Client',
    customerPlural: 'Clients',
    icon: 'leaf',
  },
  gym: {
    booking: 'Session',
    bookingPlural: 'Sessions',
    service: 'Class',
    servicePlural: 'Classes',
    customer: 'Member',
    customerPlural: 'Members',
    icon: 'barbell',
  },
  fitness: {
    booking: 'Session',
    bookingPlural: 'Sessions',
    service: 'Class',
    servicePlural: 'Classes',
    customer: 'Member',
    customerPlural: 'Members',
    icon: 'barbell',
  },
  repair: {
    booking: 'Visit',
    bookingPlural: 'Visits',
    service: 'Service',
    servicePlural: 'Services',
    customer: 'Customer',
    customerPlural: 'Customers',
    icon: 'construct',
  },
};

const DEFAULT_PRESET: CategoryPreset = {
  booking: 'Booking',
  bookingPlural: 'Bookings',
  service: 'Service',
  servicePlural: 'Services',
  customer: 'Customer',
  customerPlural: 'Customers',
  icon: 'storefront',
};

export function getCategoryPreset(category?: string): CategoryPreset {
  if (!category) return DEFAULT_PRESET;
  const key = category.toLowerCase();
  for (const k of Object.keys(PRESET_MAP)) {
    if (key.includes(k)) return PRESET_MAP[k];
  }
  return DEFAULT_PRESET;
}
