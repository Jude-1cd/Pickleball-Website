// Change these to match the venue. Hours use 24-hour numbers (7 = 7 AM, 21 = 9 PM).
window.BOOKING_CONFIG = {
  openHour: 7,          // first booking starts at 7:00 AM
  closeHour: 24,        // last booking ends at 11:59 PM (the day ends there)
  courts: ["Court 1", "Court 2"],   // use one name if there is only one court
  daysAhead: 60         // how far ahead people can book
};
