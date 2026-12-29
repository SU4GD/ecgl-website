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
  // ===== DEVELOPMENT SAMPLES: DELETE THIS BLOCK BEFORE PUBLICATION =====
  { date: '2027-01-13', title: 'SAMPLE: Lodge of Instruction', type: 'loi', time: '7:30 PM', description: 'Development test only' },
  { date: '2027-01-20', title: 'SAMPLE: Golf day', type: 'golf', description: 'Development test only' },
  { date: '2027-01-20', title: 'SAMPLE: General Purposes Committee', type: 'gp', time: '8:00 PM', description: 'Development test only' },
  { date: '2027-02-17', title: 'SAMPLE: Lodge meeting', type: 'meeting', time: '5:00 PM', description: 'Development test only' },
  // ===== END OF DEVELOPMENT SAMPLES =====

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
