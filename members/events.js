/**
 * ECGL EVENTS - the ONE place where Lodge meeting and event dates are kept.
 * Read by the members' dashboard (members/index.html, "Next meeting")
 * and by the Lodge calendar (members/calendar.html).
 * Do not type meeting dates into any page: add them here only.
 *
 * TO ADD AN EVENT, copy this pattern inside the square brackets:
 * { date: '2027-04-07', title: 'Installation Meeting', type: 'meeting', time: '5:00 PM', location: 'The Square at Upminster, Deyncourt Gardens, Upminster RM14 1DF' },
 *
 * type:  'meeting' Lodge meetings (shown as "Next meeting" on the dashboard)
 *        'loi'     Lodge of Instruction
 *        'gp'      General Purposes Committee
 *        'golf'    golf other than the Lodge's own golf events
 *                  (Lodge golf events go in golf.js, which the calendar also reads)
 *        'social'  social events
 *        'other'   anything else
 * time, location and description are optional.
 * Only add confirmed dates.
 */
window.ECGL_EVENTS = [
  // ===== 2027 MEETINGS (confirmed by the Secretary, Dec 2026; start times to be added) =====
  { date: '2027-04-07', title: 'Installation Meeting', type: 'meeting', location: 'The Square at Upminster, Deyncourt Gardens, Upminster RM14 1DF', description: 'Installation of Iain Thompson' },
  { date: '2027-07-21', title: 'Lodge Meeting', type: 'meeting', location: 'The Square at Upminster, Deyncourt Gardens, Upminster RM14 1DF' },
  { date: '2027-09-18', title: 'Lodge Meeting', type: 'meeting', location: 'Venue to be confirmed' },
  { date: '2027-11-17', title: 'Lodge Meeting', type: 'meeting', location: 'The Square at Upminster, Deyncourt Gardens, Upminster RM14 1DF' },

  // ===== PROVINCIAL EVENTS =====
  { date: '2027-03-18', title: 'Provincial Grand Lodge meeting', type: 'other', location: "Freemasons' Hall, Great Queen Street, London WC2B 5AZ" },

  // ===== LODGE OF INSTRUCTION (PROVISIONAL): three Sundays before each meeting, 10am, location to be announced =====
  { date: '2027-03-21', title: 'Lodge of Instruction (provisional)', type: 'loi', time: '10:00 AM', location: 'Location to be announced' },
  { date: '2027-03-28', title: 'Lodge of Instruction (provisional)', type: 'loi', time: '10:00 AM', location: 'Location to be announced' },
  { date: '2027-04-04', title: 'Lodge of Instruction (provisional)', type: 'loi', time: '10:00 AM', location: 'Location to be announced' },
  { date: '2027-07-04', title: 'Lodge of Instruction (provisional)', type: 'loi', time: '10:00 AM', location: 'Location to be announced' },
  { date: '2027-07-11', title: 'Lodge of Instruction (provisional)', type: 'loi', time: '10:00 AM', location: 'Location to be announced' },
  { date: '2027-07-18', title: 'Lodge of Instruction (provisional)', type: 'loi', time: '10:00 AM', location: 'Location to be announced' },
  { date: '2027-08-29', title: 'Lodge of Instruction (provisional)', type: 'loi', time: '10:00 AM', location: 'Location to be announced' },
  { date: '2027-09-05', title: 'Lodge of Instruction (provisional)', type: 'loi', time: '10:00 AM', location: 'Location to be announced' },
  { date: '2027-09-12', title: 'Lodge of Instruction (provisional)', type: 'loi', time: '10:00 AM', location: 'Location to be announced' },
  { date: '2027-10-31', title: 'Lodge of Instruction (provisional)', type: 'loi', time: '10:00 AM', location: 'Location to be announced' },
  { date: '2027-11-07', title: 'Lodge of Instruction (provisional)', type: 'loi', time: '10:00 AM', location: 'Location to be announced' },
  { date: '2027-11-14', title: 'Lodge of Instruction (provisional)', type: 'loi', time: '10:00 AM', location: 'Location to be announced' },

];

/**
 * MEETING DOCUMENTS shown on the Lodge calendar page.
 * 1. Put the PDF in the members/documents folder.
 * 2. Copy this pattern inside the square brackets:
 * { title: 'Summons, April 2027', file: 'documents/2027-04-summons.pdf', date: '2027-03-20', description: 'Installation Meeting' },
 * (date is the date the document was issued; description is optional)
 * Newest documents are shown first.
 */
window.ECGL_DOCUMENTS = [
  // ===== DEVELOPMENT SAMPLE: DELETE THIS LINE AND documents/SAMPLE-delete-before-publication.pdf BEFORE PUBLICATION =====
  { title: 'SAMPLE: Summons', file: 'documents/SAMPLE-delete-before-publication.pdf', date: '2027-01-05', description: 'Development test only' },

];
