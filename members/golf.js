/**
 * ECGL GOLF - the ONE place where Lodge golf events and results are kept.
 * Read by the members' Golf page (golf.html) and by the members' Lodge calendar.
 * Do not type golf dates into any page: add them here only.
 *
 * TO ADD AN EVENT, copy this pattern inside the events square brackets:
 * { date: '2027-06-12', title: 'ECGL Open Championship', major: 'open', venue: 'Course name, Town', time: '8:30 AM', description: 'Optional short note' },
 *
 * Optional extras for an event:
 *   endDate: '2027-04-10'   for events over more than one day (date is the first day)
 *   contact: 'Name'         the person members should speak to about the event
 *
 * major: 'open' (ECGL Open Championship), 'scramble' (Texas Scramble),
 *        'away' (away trip), 'vintage' (Four-Club Vintage Day),
 *        or leave it out for any other golf event.
 *
 * TO ADD A RESULT, copy this pattern inside the results square brackets:
 * { date: '2027-06-12', title: 'ECGL Open Championship', venue: 'Course name, Town',
 *   places: [ { place: '1st', name: 'A. Member', score: '38 pts' },
 *             { place: '2nd', name: 'B. Member', score: '36 pts' },
 *             { place: '3rd', name: 'C. Member', score: '35 pts' } ],
 *   photos: [ { src: 'images/golf/2027-open-1.jpg', alt: 'Short description of the photo' },
 *             { src: 'images/golf/2027-open-2.jpg', alt: 'Short description of the photo' } ],
 *   (the first photo is shown large; the rest appear as small photos underneath.
 *    If a small photo crops badly, add e.g. focus: 'center 60%' to choose which part stays in view)
 *   report: [ 'First paragraph of the report.', 'Second paragraph, if there is one.' ],
 *   author: 'Name of whoever wrote the report' },
 * Use plain names (no W Bro or Bro): golf events aren't formal Masonic occasions.
 * Reports are shown exactly as submitted. Only correct spelling mistakes; don't reword or shorten.
 * PUBLIC REPORTS: add  public: true,  to a result to show it on the public website too
 *   (the latest two appear on the home page, and all of them on golf-news.html).
 *   If the first photo crops badly on the home page card, add e.g. cardFocus: 'center 40%' to it.
 *   Leave it out and the result stays members-only. Results tables are never shown publicly.
 *   Before making a report public, check that everyone named or clearly pictured is happy to appear.
 * photos and report are optional. Put photos in members/images/golf/.
 * Leave a place out if there's a tie you don't want to list.
 * Newest results are shown first.
 */
window.ECGL_GOLF = {
  events: [
    { date: '2027-04-09', endDate: '2027-04-10', title: 'Away trip: Thorpeness', major: 'away', venue: 'Thorpeness Golf Club, Suffolk', contact: 'Brad Thurgood' },
  ],
  results: [
    { date: '2026-09-10',
      title: 'ECGL Open Championship', venue: 'Chelmsford Golf Club',
      public: true,
      places: [ { place: '1st', name: 'Craig Reynolds', score: '' },
                { place: '2nd', name: 'Paul Scott', score: '' } ],
      photos: [ { src: 'images/golf/open-2026-champion.jpg', alt: 'Craig Reynolds, 2026 ECGL Open Champion, with the Claret Jug', cardFocus: 'center 27%' },
                { src: '../images/bench.jpg', alt: 'Three golfers on a bench watching a tee shot on a sunny fairway' },
                { src: 'images/golf/open-2026-presentation.jpg', alt: 'A prize presentation in the clubhouse' },
                { src: 'images/golf/open-2026-laughter.jpg', alt: 'Laughter from the tables during the prize-giving', focus: 'center 62%' },
                { src: 'images/golf/open-2026-prizes.jpg', alt: 'Three prize winners in the clubhouse' } ],
      report: [ 'Chelmsford Golf Club provided a superb setting for the third annual Essex County Golf Lodge Open Championship. With an excellent turnout of members and guests, we had the luxury of having the entire course to ourselves. Despite the exceptionally hot and dry weather, the course was in fantastic condition and a pleasure to play, particularly for those visiting for the first time.',
                'As always, the scoring was varied, but the competition was keenly contested. It was Craig Reynolds who emerged victorious, taking home the coveted Claret Jug and earning the title of ‘Champion Golfer of the Year’. Paul Scott secured second place, continuing his impressive record of top-three finishes in each of the championship’s three years.',
                'A special thank you goes to Steve Martin for organising another thoroughly enjoyable day, and to the Sprint Group for their generous and much-appreciated sponsorship of the event.' ],
      author: 'John Brooks' },
    { date: '2026-12-06',
      title: 'Christmas Jumper Golf Day', venue: 'The Burstead Golf Club, Billericay',
      places: [ ],
      photos: [ { src: 'images/golf/xmas-2026-team1.jpg', alt: 'Four golfers in Christmas jumpers by the lake' },
                { src: 'images/golf/xmas-2026-team2.jpg', alt: 'Four golfers in Christmas jumpers and woolly hats on the course' },
                { src: 'images/golf/xmas-2026-clubhouse.jpg', alt: 'Members in Christmas jumpers in the clubhouse after the round' } ],
      report: [ 'Essex County Golf Lodge 10045 Annual Christmas Jumper Golf Day. Held at the Burstead Club Billericay. A great days fun Texas Shambles followed with Ham, Egg and Chips. Ends 2026 with our 5th tournament of the year. The bats now safely stored away for another year and look forward to the festive season and 2027 for more great Golf.' ],
      author: 'Christian Webb' },
    { date: '2026-10-17',
      title: 'Vintage Golf Day & Four-Club Challenge', venue: 'Maylands Golf Club',
      public: true,
      places: [ { place: '1st', name: 'Iain Thompson', score: '36 pts' },
                { place: '2nd', name: 'Steve Keating', score: '33 pts (countback)' } ],
      // 3rd place: add here if known, e.g. { place: '3rd', name: 'Name', score: '33 pts (countback)' },
      author: 'Paul Scott',
      photos: [ { src: 'images/golf/vintage-2026-group.jpg', alt: 'The Vintage Day field lined up on the green in 1920s and 1930s golfing dress' },
                { src: 'images/golf/vintage-2026-fairway.jpg', alt: 'Three golfers in flat caps and plus fours waiting on the fairway, in black and white' },
                { src: 'images/golf/vintage-2026-winner.jpg', alt: 'Iain Thompson being presented with his prize' } ],
      report: [ '26 golfers from across the province gathered at Maylands Golf Club to participate in the second Vintage Golf Day & 4 Club Challenge.',
                'The dress code only stipulated a collared shirt, tie and period (1920/1930) correct hat, but everyone stepped up their game and really set a high bar on their outfits!',
                'With only 4 clubs, the challenge was on, and whilst some struggled (myself included), others performed exceptionally well!',
                'With four players placed 5th to 2nd tied on 33 points, it was Iain Thompson who stole the honours with a well deserved 36 points!' ] },
  ]
};
