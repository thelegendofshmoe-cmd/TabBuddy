// Starter songs and warm-ups for Fretlight, written in alphaTex.
// Every piece here is public domain (traditional or composed before 1929)
// or an original exercise. String 1 is the high e string, string 6 the low E.
(function () {
  const STD = String.raw`\tuning (e4 b3 g3 d3 a2 e2)`;

  const songs = [
    {
      id: 'spider',
      group: 'Warm-ups',
      title: 'Finger spider 1-2-3-4',
      about: 'One finger per fret, every string, up and back. Wakes up the left hand.',
      tex: String.raw`\title "Finger spider 1-2-3-4"
\subtitle "Warm-up"
\tempo 70
.
${STD}
:8 1.6 2.6 3.6 4.6 1.5 2.5 3.5 4.5 |
1.4 2.4 3.4 4.4 1.3 2.3 3.3 4.3 |
1.2 2.2 3.2 4.2 1.1 2.1 3.1 4.1 |
4.1 3.1 2.1 1.1 4.2 3.2 2.2 1.2 |
4.3 3.3 2.3 1.3 4.4 3.4 2.4 1.4 |
4.5 3.5 2.5 1.5 4.6 3.6 2.6 1.6`
    },
    {
      id: 'pentatonic',
      group: 'Warm-ups',
      title: 'E minor pentatonic, open position',
      about: 'The scale behind most rock and blues solos, up and down, ending on an E minor chord.',
      tex: String.raw`\title "E minor pentatonic"
\subtitle "Open position scale"
\tempo 80
.
${STD}
:8 0.6 3.6 0.5 2.5 0.4 2.4 0.3 2.3 |
0.2 3.2 0.1 3.1 3.1 0.1 3.2 0.2 |
2.3 0.3 2.4 0.4 2.5 0.5 3.6 0.6 |
(0.6 2.5 2.4 0.3 0.2 0.1).1`
    },
    {
      id: 'blues',
      group: 'Warm-ups',
      title: '12-bar blues shuffle in E',
      about: 'The classic two-string boogie pattern on E, A and B. Palm mute it lightly.',
      tex: String.raw`\title "12-bar blues shuffle in E"
\subtitle "Original exercise"
\tempo 90
.
${STD}
:8 (0.6 2.5) (0.6 2.5) (0.6 4.5) (0.6 4.5) (0.6 2.5) (0.6 2.5) (0.6 4.5) (0.6 4.5) |
(0.6 2.5) (0.6 2.5) (0.6 4.5) (0.6 4.5) (0.6 2.5) (0.6 2.5) (0.6 4.5) (0.6 4.5) |
(0.6 2.5) (0.6 2.5) (0.6 4.5) (0.6 4.5) (0.6 2.5) (0.6 2.5) (0.6 4.5) (0.6 4.5) |
(0.6 2.5) (0.6 2.5) (0.6 4.5) (0.6 4.5) (0.6 2.5) (0.6 2.5) (0.6 4.5) (0.6 4.5) |
(0.5 2.4) (0.5 2.4) (0.5 4.4) (0.5 4.4) (0.5 2.4) (0.5 2.4) (0.5 4.4) (0.5 4.4) |
(0.5 2.4) (0.5 2.4) (0.5 4.4) (0.5 4.4) (0.5 2.4) (0.5 2.4) (0.5 4.4) (0.5 4.4) |
(0.6 2.5) (0.6 2.5) (0.6 4.5) (0.6 4.5) (0.6 2.5) (0.6 2.5) (0.6 4.5) (0.6 4.5) |
(0.6 2.5) (0.6 2.5) (0.6 4.5) (0.6 4.5) (0.6 2.5) (0.6 2.5) (0.6 4.5) (0.6 4.5) |
(2.5 4.4) (2.5 4.4) (2.5 6.4) (2.5 6.4) (2.5 4.4) (2.5 4.4) (2.5 6.4) (2.5 6.4) |
(0.5 2.4) (0.5 2.4) (0.5 4.4) (0.5 4.4) (0.5 2.4) (0.5 2.4) (0.5 4.4) (0.5 4.4) |
(0.6 2.5) (0.6 2.5) (0.6 4.5) (0.6 4.5) (0.6 2.5) (0.6 2.5) (0.6 4.5) (0.6 4.5) |
(2.5 4.4) (2.5 4.4) (2.5 6.4) (2.5 6.4) (2.5 4.4) (2.5 4.4) (2.5 6.4) (2.5 6.4)`
    },
    {
      id: 'twinkle',
      group: 'Songs',
      title: 'Twinkle, Twinkle, Little Star',
      about: 'Traditional. All on the top two strings, a gentle first song.',
      tex: String.raw`\title "Twinkle, Twinkle, Little Star"
\subtitle "Traditional"
\tempo 90
.
${STD}
:4 1.2 1.2 3.1 3.1 | :4 5.1 5.1 3.1.2 | :4 1.1 1.1 0.1 0.1 | :4 3.2 3.2 1.2.2 |
:4 3.1 3.1 1.1 1.1 | :4 0.1 0.1 3.2.2 | :4 3.1 3.1 1.1 1.1 | :4 0.1 0.1 3.2.2 |
:4 1.2 1.2 3.1 3.1 | :4 5.1 5.1 3.1.2 | :4 1.1 1.1 0.1 0.1 | :4 3.2 3.2 1.2.2`
    },
    {
      id: 'ode',
      group: 'Songs',
      title: 'Ode to Joy',
      about: 'Beethoven, public domain. Melody on the B and high e strings, one low G at the end of the third line.',
      tex: String.raw`\title "Ode to Joy"
\subtitle "Ludwig van Beethoven"
\tempo 100
.
${STD}
:4 0.1 0.1 1.1 3.1 | :4 3.1 1.1 0.1 3.2 | :4 1.2 1.2 3.2 0.1 | :4 0.1.4{d} 3.2.8 3.2.2 |
:4 0.1 0.1 1.1 3.1 | :4 3.1 1.1 0.1 3.2 | :4 1.2 1.2 3.2 0.1 | :4 3.2.4{d} 1.2.8 1.2.2 |
:4 3.2 3.2 0.1 1.2 | :4 3.2 0.1.8 1.1.8 0.1.4 1.2.4 | :4 3.2 0.1.8 1.1.8 0.1.4 3.2.4 | :4 1.2 3.2 0.3.2 |
:4 0.1 0.1 1.1 3.1 | :4 3.1 1.1 0.1 3.2 | :4 1.2 1.2 3.2 0.1 | :4 3.2.4{d} 1.2.8 1.2.2`
    },
    {
      id: 'jingle',
      group: 'Songs',
      title: 'Jingle Bells (chorus)',
      about: 'James Lord Pierpont, 1857. Repeated notes are good practice for wait mode.',
      tex: String.raw`\title "Jingle Bells"
\subtitle "James Lord Pierpont (chorus)"
\tempo 110
.
${STD}
:4 0.1 0.1 0.1.2 | :4 0.1 0.1 0.1.2 | :4 0.1 3.1 1.2.4{d} 3.2.8 | :4 0.1.1 |
:4 1.1 1.1 1.1.4{d} 1.1.8 | :4 1.1 0.1 0.1 0.1.8 0.1.8 | :4 0.1 3.2 3.2 0.1 | :4 3.2.2 3.1.2 |
:4 0.1 0.1 0.1.2 | :4 0.1 0.1 0.1.2 | :4 0.1 3.1 1.2.4{d} 3.2.8 | :4 0.1.1 |
:4 1.1 1.1 1.1 1.1 | :4 1.1 0.1 0.1 0.1.8 0.1.8 | :4 3.1 3.1 1.1 3.2 | :4 1.2.1`
    },
    {
      id: 'birthday',
      group: 'Songs',
      title: 'Happy Birthday',
      about: 'Mildred and Patty Hill, public domain in the US since 2016. In 3/4 time.',
      tex: String.raw`\title "Happy Birthday"
\subtitle "Mildred J. Hill and Patty Hill"
\tempo 100
.
${STD}
\ts (3 4) r.2 0.3.8{d} 0.3.16 | 2.3.4 0.3.4 1.2.4 | 0.2.2 0.3.8{d} 0.3.16 | 2.3.4 0.3.4 3.2.4 |
1.2.2 0.3.8{d} 0.3.16 | 3.1.4 0.1.4 1.2.4 | 0.2.4 2.3.4 1.1.8{d} 1.1.16 | 0.1.4 1.2.4 3.2.4 |
1.2.2{d}`
    },
    {
      id: 'greensleeves',
      group: 'Songs',
      title: 'Greensleeves',
      about: 'Traditional English tune in A minor, 3/4. Dotted rhythms all the way through.',
      tex: String.raw`\title "Greensleeves"
\subtitle "Traditional"
\tempo 100
.
${STD}
\ts (3 4) r.2 2.3.4 | 1.2.2 3.2.4 | 0.1.4{d} 1.1.8 0.1.4 | 3.2.2 0.2.4 | 0.3.4{d} 2.3.8 0.2.4 |
1.2.2 2.3.4 | 2.3.4{d} 1.3.8 2.3.4 | 0.2.2 1.3.4 | 2.4.2 2.3.4 |
1.2.2 3.2.4 | 0.1.4{d} 1.1.8 0.1.4 | 3.2.2 0.2.4 | 0.3.4{d} 2.3.8 0.2.4 |
1.2.4{d} 0.2.8 2.3.4 | 1.3.4{d} 4.4.8 1.3.4 | 2.3.2{d} | (2.3 1.2 0.1).2{d}`
    },
    {
      id: 'elise',
      group: 'Songs',
      title: 'Für Elise (opening)',
      about: 'Beethoven, public domain. The famous opening phrase, moved down an octave to sit in open position.',
      tex: String.raw`\title "Für Elise"
\subtitle "Ludwig van Beethoven (opening)"
\tempo 70
.
${STD}
\ts (3 8) r.4 0.1.16 4.2.16 | 0.1.16 4.2.16 0.1.16 0.2.16 3.2.16 1.2.16 | 2.3.8 r.16 3.5.16 2.4.16 2.3.16 |
0.2.8 r.16 2.4.16 1.3.16 0.2.16 | 1.2.8 r.16 2.4.16 0.1.16 4.2.16 |
0.1.16 4.2.16 0.1.16 0.2.16 3.2.16 1.2.16 | 2.3.8 r.16 3.5.16 2.4.16 2.3.16 |
0.2.8 r.16 2.4.16 1.2.16 0.2.16 | 2.3.4{d}`
    },
    {
      id: 'romance',
      group: 'Fingerstyle',
      title: 'Romance (opening phrase)',
      about: 'Anonymous Spanish romance, public domain. Melody on the high e with open B and G strings in triplets.',
      tex: String.raw`\title "Romance"
\subtitle "Anonymous (opening phrase)"
\tempo 60
.
${STD}
\ts (3 4) (7.1 0.6).8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} 7.1.8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} 7.1.8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} |
(7.1 0.6).8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} 5.1.8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} 3.1.8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} |
(3.1 0.6).8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} 2.1.8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} 0.1.8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} |
(0.1 0.6).8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} 3.1.8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} 7.1.8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} |
(7.1 0.6).8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} 7.1.8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} 7.1.8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} |
(7.1 0.6).8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} 5.1.8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} 3.1.8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} |
(3.1 0.6).8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} 2.1.8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} 0.1.8{tu 3} 0.2.8{tu 3} 0.3.8{tu 3} |
(0.6 2.5 2.4 0.3 0.2 0.1).2{d}`
    }
  ];

  (typeof window !== 'undefined' ? window : globalThis).FRET_SONGS = songs;
})();
