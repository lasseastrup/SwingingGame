/**
 * Everything anybody says (VISION §3, §4). One line, one breath; two sentences at most. The car never
 * speaks.
 *
 * Each row is `[name, speaker, text, read?]`. `read` is the same line as the voice should perform it,
 * with bracketed directions; it never changes what is said by more than a pause. The recordings are
 * made from this file by `tools/voice/` (a line whose text, reading or speaker changes is recorded
 * again) and played by the audio system's voice player under the line's id, `<scene>.<name>`.
 *
 * The one rule of the plot that must survive every rewrite: in the advert the Director shouts for *a
 * hand*, and the Moon hears it; at the end the Announcer shouts it, and the whole city does.
 */
import type { SpeakerId, VoiceChannel, VoiceLine } from '../contracts/story';

type Row = [name: string, speaker: SpeakerId, text: string, read?: string];

const SCENES: Record<string, { channel?: VoiceChannel; rows: Row[] }> = {
  // -------------------------------------------------------------------------------------------
  // The titles, read by the Announcer. He warms to them one by one.
  title: {
    channel: 'announcer',
    rows: [
      ['arms', 'gary', 'Car… with arms?', '[baffled, still professional] Car… with ARMS?'],
      ['pizza', 'gary', 'Car with pizza?', '[doubtful] Car with… pizza?'],
      ['hat', 'gary', 'Car with hat?', '[mildly amused] Car with hat?'],
      ['legs', 'gary', 'Car with legs?', '[curious] Car with LEGS?'],
      ['legsNo', 'gary', 'Car With Legs.', '[corrected, quickly] Car With Legs.'],
      ['ticket', 'gary', 'Car with ticket?', '[worried] Car with… ticket?'],
      ['cow', 'gary', 'Car with cow?', '[delighted disbelief] Car with COW?'],
      ['disguise', 'gary', 'Car with disguise?', '[whispers, conspiratorial] Car with disguise?'],
      ['friends', 'gary', 'Car with friends?', '[warm, a little choked] Car with friends?'],
      ['wheels', 'gary', 'Man… with wheels?', '[stunned] MAN… with WHEELS?'],
      ['moon', 'gary', 'Car with Moon?', '[awed, quiet] Car with… Moon?'],
      ['moonArms', 'gary', 'Moon with arms?', '[full of wonder] MOON with arms?'],
      ['car', 'gary', 'A car.', '[very quiet, sad] A car.'],
      ['nana', 'gary', 'Car with Nana?', '[softly, hopeful] Car with Nana?'],
      ['final', 'gary', 'Car with arms.', '[gentle, certain, proud] Car with arms.'],
    ],
  },

  // -------------------------------------------------------------------------------------------
  // 0. A CAR.
  advert: {
    channel: 'announcer',
    rows: [
      ['introducing', 'gary', 'Introducing… a car.', '[velvety, luxurious, slow] Introducing… a car.'],
      ['zero', 'gary', 'Four wheels. One engine. Zero surprises.', '[velvety] Four wheels. One engine. [pause] Zero… surprises.'],
      ['stops', 'gary', 'It goes. It stops. It has seen a hill.', '[velvety, reverent] It goes. It stops. [pause] It has seen… a hill.'],
      ['normal', 'gary', 'The all-new Normal, from Normal Motors.', '[velvety] The all-new Normal. From Normal Motors.'],
      ['hand1', 'director', 'Cut! The sign’s slipping. Can somebody give me a hand?', '[shouting from across a big room, stressed] Cut! The sign’s slipping! Can somebody give me a HAND?'],
      ['hand2', 'director', 'Anybody? I just need a hand!', '[shouting from across a big room, more stressed] Anybody? I just need a HAND!'],
      ['thanks', 'director', 'Thank you.', '[off-mic, distracted, relieved] Thank you.'],
      ['responsive', 'gary', 'With its responsive…', '[velvety, then trailing off, confused] With its… responsive…'],
      ['anArm', 'gary', 'That’s an arm.', '[dropping the voice, flat] That’s an arm.'],
      ['twoArms', 'gary', 'That’s two arms.', '[flat, quieter] That’s two arms.'],
      ['keepReading', 'director', 'Keep reading, Gary! We’re live!', '[hissing whisper-shout] Keep READING, Gary! We’re LIVE!'],
      ['nowWith', 'gary', 'The all-new Normal. Now with… arms?', '[velvety again, badly shaken] The all-new Normal. Now with… arms?'],
      ['dontTouch', 'gary', 'Please don’t touch the…', '[polite panic] Please don’t touch the…'],
      ['set', 'gary', '…set.', '[after a long crash, defeated] …set.'],
      ['delivery', 'gary', 'Delivery in three to five business days.', '[velvety, fast, legal small print] Delivery in three to five business days.'],
    ],
  },

  // -------------------------------------------------------------------------------------------
  // 1. CAR WITH ARMS?
  arms: {
    channel: 'world',
    rows: [
      ['isThat', 'crowd1', 'Is that a car?', '[hushed] Is that… a car?'],
      ['itsGot', 'crowd2', 'It’s got…', '[hushed, unsure] It’s got…'],
      ['dontSay', 'crowd3', 'Don’t say it.', '[flat] Don’t say it.'],
      ['armsThen', 'crowd2', '…arms.', '[hushed] …arms.'],
      ['highFive', 'pip', 'High five!', '[a bright, fearless child] High FIVE!'],
      ['upHere', 'pip', 'Up here! The hand! It’s the bit on the end!', '[helpful child] Up here! The hand! It’s the bit on the END!'],
      ['holdIt', 'pip', 'Stick your arm out and drive past me!', '[encouraging child] Stick your arm out and drive PAST me!'],
      ['best', 'pip', 'That is the best thing that has ever happened to me.', '[breathless child] That is the best thing that has EVER happened to me.'],
      ['castle', 'pip', 'And I’ve been to a bouncy castle.', '[serious child] And I’ve been to a bouncy castle.'],
      ['everybody', 'pip', 'EVERYBODY! IT DOES HIGH FIVES!', '[child shouting down a street] EVERYBODY! IT DOES HIGH FIIIVES!'],
      ['meNext', 'crowd4', 'Me next!', '[excited] Me next!'],
      ['notTouching', 'crowd5', 'I’m not touching that.', '[grumpy older man] I’m not touching that.'],
      ['touched', 'crowd5', 'All right. I touched it. I get it now.', '[grumpy older man, moved] All right. I touched it. [pause] I get it now.'],
      ['cat', 'pip', 'My cat’s on that roof. He’s called Mister Business.', '[child] My cat’s on that roof. He’s called Mister Business.'],
      ['meeting', 'pip', 'He went up for a meeting.', '[child, matter of fact] He went up for a meeting.'],
      ['reach', 'pip', 'You look like you can reach things.', '[child, hopeful] You look like you can reach things.'],
      ['likes', 'pip', 'He likes you! He only sits on things he respects.', '[child, impressed] He LIKES you! He only sits on things he respects.'],
    ],
  },
  armsRadio: {
    channel: 'announcer',
    rows: [
      ['handbook', 'gary', 'I’ve looked in the handbook. Page nine: “Do not.” That’s the whole page.', '[leafing through paper, puzzled] I’ve looked in the handbook. Page nine: “Do not.” That’s the whole page.'],
      ['quiteGood', 'gary', 'That was… actually rather good.', '[surprised, off-script] That was… actually rather good.'],
    ],
  },
  armsCall: {
    channel: 'radio',
    rows: [
      ['myCar', 'nana', 'Hello, dear. Is that my car?', '[warm old lady on the phone] Hello, dear. Is that my car?'],
      ['beige', 'nana', 'I ordered a beige one. It was coming at nine.', '[warm old lady, not cross at all] I ordered a beige one. It was coming at nine.'],
      ['noRush', 'nana', 'No rush. I’ve got my knitting.', '[warm old lady] No rush. I’ve got my knitting.'],
      ['toot', 'nana', 'Toot if you’re on your way.', '[warm old lady] Toot if you’re on your way.'],
      ['yes', 'nana', 'I’ll take that as a yes.', '[warm old lady, amused] I’ll take that as a yes.'],
    ],
  },

  // -------------------------------------------------------------------------------------------
  // 2. CAR WITH PIZZA?
  pizza: {
    channel: 'world',
    rows: [
      ['you', 'olive', 'You! With the arms! Do you believe in pizza?', '[theatrical, booming] YOU! With the ARMS! Do you believe… in PIZZA?'],
      ['quit', 'olive', 'My driver quit. “They live on a crane, Olive.” People on cranes get HUNGRY!', '[theatrical outrage] My driver quit. “They live on a crane, Olive.” People on cranes get HUNGRY!'],
      ['oneHand', 'olive', 'Five pizzas, one hand. Do not tilt them. I will know.', '[grave] Five pizzas, one hand. Do not tilt them. [pause] I will know.'],
      ['march', 'crowd1', 'I ordered this in March.', '[deadpan] I ordered this in March.'],
      ['allDay', 'crowd6', 'I’ve been looking down at that restaurant all day.', '[relieved, up on a crane, wind] I’ve been looking down at that restaurant ALL day.'],
      ['anchovy', 'crowd3', 'Anchovy. For the atmosphere.', '[contented, on a boat] Anchovy. For the atmosphere.'],
      ['doArms', 'crowd4', 'Do the arms come with it?', '[curious] Do the arms come with it?'],
      ['plain', 'norm', 'One pizza. Plain. No toppings. No topping of any kind.', '[clipped, nasal official] One pizza. Plain. No toppings. No topping of ANY kind.'],
      ['anArm', 'norm', 'Is that an arm?', '[clipped, nasal, slowly horrified] Is that… an arm?'],
      ['form', 'norm', 'I’m going to need a form.', '[clipped, nasal, shaken] I’m going to need a FORM.'],
    ],
  },
  pizzaRadio: {
    channel: 'radio',
    rows: [
      ['balcony', 'olive', 'Table one is a balcony. Throw it like you love it.', '[theatrical, over a radio] Table one is a balcony. THROW it like you LOVE it.'],
      ['leaning', 'olive', 'They are leaning! I can feel them leaning!', '[theatrical alarm] They are LEANING! I can FEEL them leaning!'],
      ['street', 'olive', 'That was a four cheese! Now it is a one street!', '[theatrical heartbreak] That was a four CHEESE! Now it is a one STREET!'],
      ['round', 'olive', 'It is still round! Beautiful!', '[theatrical joy] It is still ROUND! Beautiful!'],
      ['cold', 'olive', 'It is getting cold! A cold pizza is just a plate!', '[theatrical dread] It is getting COLD! A cold pizza is just a PLATE!'],
      ['sitDown', 'olive', 'Five pizzas. Five round pizzas. I am going to sit down.', '[theatrical, overcome, quiet] Five pizzas. Five ROUND pizzas. [pause] I am going to sit down.'],
      ['smell', 'nana', 'Are you nearly here, dear? I can smell pepperoni.', '[warm old lady on the phone] Are you nearly here, dear? I can smell pepperoni.'],
      ['mittens', 'nana', 'I’ve knitted you some mittens. I guessed the size.', '[warm old lady] I’ve knitted you some mittens. I guessed the size.'],
      ['longer', 'nana', 'I’ve started on something longer. I don’t know what it is yet.', '[warm old lady, musing] I’ve started on something longer. I don’t know what it is yet.'],
    ],
  },

  // -------------------------------------------------------------------------------------------
  // 3. CAR WITH HAT?
  hat: {
    channel: 'world',
    rows: [
      ['tall', 'mayor', 'Citizens! I stand before you a tall man.', '[pompous, small voice trying to be big] CITIZENS! I stand before you… a TALL man.'],
      ['aMan', 'mayor', '…I stand before you a man.', '[pompous, deflating] …I stand before you… a man.'],
      ['building', 'mayor', 'That hat is the third-tallest building in the city!', '[pompous distress] That hat is the third-tallest BUILDING in the city!'],
      ['afterIt', 'mayor', 'After it! That was an official sentence!', '[pompous, shrill] After it! That was an OFFICIAL sentence!'],
      ['itsMayor', 'crowd1', 'It’s the mayor!', '[excited] It’s the mayor!'],
      ['looksWell', 'crowd2', 'He looks well.', '[approving] He looks well.'],
      ['speech', 'crowd3', 'Speech!', '[shouting from a crowd] SPEECH!'],
      ['right', 'crowd4', 'He’s right, you know.', '[nodding, impressed] He’s right, you know.'],
      ['nothing', 'crowd5', 'At last. Somebody who says nothing and means it.', '[grumpy older man, moved] At last. Somebody who says NOTHING… and means it.'],
      ['taxes', 'crowd6', 'Did you see that? That was the sign for more benches!', '[thrilled] Did you see that? That was the sign for more BENCHES!'],
      ['mySpeech', 'mayor', 'That was my speech.', '[pompous, wounded] That was MY speech.'],
      ['better', 'mayor', 'It was better.', '[pompous, honest, small] It was better.'],
      ['spare', 'mayor', 'Keep the spare. One must always have a spare.', '[pompous, generous] Keep the spare. One must ALWAYS have a spare.'],
    ],
  },
  hatRadio: {
    channel: 'announcer',
    rows: [
      ['corner', 'gary', 'And the hat takes the corner beautifully.', '[sports commentator, hushed] And the hat… takes the corner… beautifully.'],
      ['firstHat', 'gary', 'Four thousand car adverts. This is my first hat.', '[wistful] Four thousand car adverts. This is my first hat.'],
      ['gotIt', 'gary', 'Got it! Hasn’t got it.', '[thrilled, then not] GOT it! [pause] Hasn’t got it.'],
      ['disagrees', 'gary', 'Got it again. The hat disagrees.', '[amused] Got it again. [pause] The hat disagrees.'],
      ['suits', 'gary', 'It’s on. It suits you. I hate how much it suits you.', '[delighted, reluctantly] It’s on. It… suits you. I HATE how much it suits you.'],
      ['justHat', 'perigee', 'Hello? Is anybody else looking at the Moon? No? Just the hat. Fine.', '[breathless woman on a crackling radio, frazzled] Hello? Is anybody ELSE looking at the Moon? No? [sighs] Just the hat. Fine.'],
    ],
  },

  // -------------------------------------------------------------------------------------------
  // 4. CAR WITH LEGS?
  legs: {
    channel: 'world',
    rows: [
      ['fullStop', 'legs', 'Car With Legs. Full stop.', '[cool, lazy, movie star] Car With Legs. Full stop.'],
      ['sweet', 'legs', 'Oh, you’ve still got the question mark. That’s sweet. I had one.', '[cool, lazy, movie star] Oh… you’ve still got the question mark. That’s sweet. I had one.'],
      ['race', 'legs', 'Rooftops. First to the Needle. Try not to roll anywhere.', '[cool, lazy] Rooftops. First to the Needle. Try not to… ROLL anywhere.'],
      ['noMark', 'legs', 'No question mark, Gary.', '[cool, patient] No question mark, Gary.'],
      ['toHere', 'legs', 'Legs up to here. Look. Here.', '[cool, over the shoulder] Legs up to here. Look. HERE.'],
      ['stroll', 'legs', 'I’m not running, by the way. This is a stroll.', '[cool, not out of breath] I’m not running, by the way. This is a stroll.'],
      ['jog', 'legs', 'All right. This is a jog.', '[slightly out of breath, hiding it] All right. THIS is a jog.'],
      ['above', 'legs', 'How are you behind me AND above me?', '[losing cool] How are you behind me AND above me?'],
      ['huh', 'legs', 'Huh.', '[genuinely impressed, quiet] Huh.'],
      ['howLost', 'legs', 'You know how I lost mine? The question mark?', '[cool, softer] You know how I lost mine? The question mark?'],
      ['stopped', 'legs', 'One day people just stopped asking.', '[cool, gentle] One day… people just stopped asking.'],
      ['glasses', 'legs', 'Take the glasses. I’ve got eleven pairs.', '[cool, generous] Take the glasses. I’ve got eleven pairs.'],
      ['whatever', 'legs', 'High… whatever this is.', '[cool, awkward] High… whatever THIS is.'],
      ['again', 'legs', 'Again? I’ve got all day. I’ve got all leg.', '[cool, smug] Again? I’ve got all day. I’ve got all LEG.'],
    ],
  },

  // -------------------------------------------------------------------------------------------
  // 5. CAR WITH TICKET?
  ticket: {
    channel: 'world',
    rows: [
      ['why', 'norm', 'Department of Normal Vehicles. Do you know why I stopped you?', '[clipped, nasal official] Department of Normal Vehicles. Do you know why I stopped you?'],
      ['those', 'norm', 'Yes. Those.', '[clipped, nasal] Yes. THOSE.'],
      ['fourThings', 'norm', 'A car has four things. Wheels. That is the list.', '[clipped, nasal, reciting] A car has four things. Wheels. THAT is the list.'],
      ['clampYou', 'norm', 'I’m going to have to clamp you.', '[clipped, nasal, almost sorry] I’m going to have to clamp you.'],
      ['deposit', 'norm', 'There was a deposit on that.', '[clipped, nasal, small] There was a DEPOSIT on that.'],
      ['others', 'norm', 'Release the other clamps.', '[clipped, nasal, into a walkie-talkie] Release… the OTHER clamps.'],
      ['theyreNew', 'norm', 'Do not touch the clamps! They’re new!', '[clipped, nasal, shouting] Do NOT touch the clamps! They’re NEW!'],
      ['sendingBack', 'norm', 'Stop sending them back!', '[clipped, nasal, shouting] Stop sending them BACK!'],
      ['resisting', 'norm', 'You are resisting parking!', '[clipped, nasal, through a megaphone] You are RESISTING PARKING!'],
      ['clampomatic', 'norm', 'Fine. Clamp-o-Matic.', '[clipped, nasal, icy] Fine. [pause] Clamp-o-Matic.'],
      ['budget', 'norm', 'That was the whole budget.', '[clipped, nasal, hollow] That was the WHOLE budget.'],
      ['notOver', 'norm', 'This isn’t over. There’s a form for it not being over.', '[clipped, nasal, gathering dignity] This isn’t over. There’s a FORM for it not being over.'],
    ],
  },
  ticketRadio: {
    channel: 'announcer',
    rows: [
      ['itClamps', 'gary', 'The Clamp-o-Matic. It clamps. O-matically.', '[velvety advert voice, enjoying it] The Clamp-o-Matic. It clamps. [pause] O-matically.'],
      ['returnTo', 'gary', 'Return to sender.', '[quietly thrilled] Return… to sender.'],
    ],
  },
  ticketCall: {
    channel: 'radio',
    rows: [
      ['news', 'nana', 'There’s a man on the news shouting at a car, dear. Is it you?', '[warm old lady on the phone] There’s a man on the news shouting at a car, dear. Is it you?'],
      ['photogenic', 'nana', 'You’re very photogenic.', '[warm old lady, proud] You’re VERY photogenic.'],
      ['sleeve', 'nana', 'It’s coming along, this. It might be a sleeve. Or a draught excluder.', '[warm old lady, knitting needles] It’s coming along, this. It might be a sleeve. Or a draught excluder.'],
    ],
  },

  // -------------------------------------------------------------------------------------------
  // 6. CAR WITH COW?
  cow: {
    channel: 'world',
    rows: [
      ['seen', 'bo', 'Afternoon. You seen a cow?', '[slow, unbothered farmer] Afternoon. [pause] You seen a cow?'],
      ['tryUp', 'bo', 'Try up.', '[slow, unbothered] Try up.'],
      ['theyDo', 'bo', 'They do that.', '[slow, unbothered] They do that.'],
      ['doThey', 'perigee', 'Do they?', '[breathless woman] DO they?'],
      ['no', 'bo', 'No.', '[slow, considering it] …No.'],
      ['letters', 'perigee', 'It’s the Moon! It’s closer! I’ve written the mayor forty letters!', '[breathless woman, urgent] It’s the MOON! It’s CLOSER! I’ve written the mayor FORTY letters!'],
      ['stationery', 'perigee', 'He thanked me for the stationery.', '[breathless woman, flat] He thanked me for the stationery.'],
      ['susan', 'bo', 'That’s Susan. She’s the brave one.', '[slow, fond] That’s Susan. She’s the brave one.'],
      ['denise', 'bo', 'That’s Denise. Don’t look at her directly.', '[slow, careful] That’s Denise. [pause] Don’t look at her directly.'],
      ['dunno', 'bo', 'That’s… I don’t know who that is.', '[slow, squinting] That’s… I don’t know who that is.'],
      ['twelve', 'bo', 'Twelve cows. I had eleven.', '[slow, mildly pleased] Twelve cows. [pause] I had eleven.'],
      ['leaning', 'perigee', 'It isn’t falling. It’s leaning. Like it wants to see something.', '[breathless woman, slowing down, wondering] It isn’t falling. It’s… leaning. Like it wants to SEE something.'],
      ['nosy', 'bo', 'Always been nosy, the Moon.', '[slow, unbothered] Always been nosy, the Moon.'],
    ],
  },
  cowRadio: {
    channel: 'radio',
    rows: [
      ['notThatEnd', 'perigee', 'Grab it by the… no. Other end.', '[breathless woman over a radio] Grab it by the… no. OTHER end.'],
      ['wool', 'nana', 'My wool’s floating, dear. Is that you?', '[warm old lady on the phone] My wool’s floating, dear. Is that you?'],
      ['handy', 'nana', 'It’s quite handy. I don’t have to bend.', '[warm old lady, pleased] It’s quite handy. I don’t have to bend.'],
    ],
  },

  // -------------------------------------------------------------------------------------------
  // 7. CAR WITH DISGUISE?
  disguise: {
    channel: 'world',
    rows: [
      ['test', 'norm', 'The Normal Vehicle Test. Pass it, and I leave you alone for ever.', '[clipped, nasal official] The Normal Vehicle Test. Pass it, and I leave you alone for EVER.'],
      ['madeYou', 'pip', 'I made you a disguise. It’s a car. On a box. On a car.', '[proud child, whispering] I made you a disguise. It’s a car. On a box. On a car.'],
      ['normally', 'norm', 'Past the normal people. At a normal speed. I’ll be watching. Normally.', '[clipped, nasal] Past the normal people. At a normal speed. I’ll be watching. [pause] Normally.'],
      ['five', 'crowd1', 'High five?', '[hopeful, sweet] High five?'],
      ['shame', 'crowd2', 'Oh look. A perfectly ordinary car. Shame.', '[disappointed] Oh look. A perfectly ordinary car. [sighs] Shame.'],
      ['dog', 'crowd3', 'My dog wants to shake hands with somebody.', '[sad] My dog wants to shake hands with somebody.'],
      ['jar', 'crowd6', 'If only somebody strong could open this jar!', '[hinting loudly] If ONLY somebody STRONG could open this JAR!'],
      ['wave', 'norm', 'Was that a wave? That was a wave.', '[clipped, nasal, suspicious] Was that a wave? That was a wave.'],
      ['mostNormal', 'norm', 'I have to say, that was the most normal thing I have ever…', '[clipped, nasal, moved] I have to say… that was the most normal thing I have ever…'],
      ['melons', 'crowd4', 'My pram! My pram’s got my melons in it!', '[screaming] My PRAM! My pram’s got my MELONS in it!'],
      ['armsNorm', 'norm', 'ARMS!', '[clipped, nasal, triumphant shriek] ARMS!'],
      ['knewIt', 'norm', 'I knew it! I saw it, and I wrote it down!', '[clipped, nasal, ecstatic] I KNEW it! I saw it, and I WROTE IT DOWN!'],
      ['worthIt', 'pip', 'Worth it.', '[child, deeply satisfied] Worth it.'],
    ],
  },
  disguiseRadio: {
    channel: 'announcer',
    rows: [
      ['dontWave', 'gary', 'Don’t wave. Don’t wave. Don’t wave.', '[whispers, tense] Don’t wave. Don’t wave. Don’t WAVE.'],
      ['iceCream', 'gary', 'Somebody’s dropped an ice cream. Leave it. It’s gone.', '[whispers, tense] Somebody’s dropped an ice cream. Leave it. [pause] It’s gone.'],
      ['sneeze', 'gary', 'Is it going to sneeze? Can it sneeze?', '[whispers, alarmed] Is it going to SNEEZE? CAN it sneeze?'],
      ['goOn', 'gary', 'Oh, go on, then.', '[fond, giving in] Oh… go ON, then.'],
    ],
  },

  // -------------------------------------------------------------------------------------------
  // 8. CAR WITH FRIENDS?
  friends: {
    channel: 'world',
    rows: [
      ['right', 'perigee', 'It’s happening! I would like it noted that I was right!', '[breathless woman, terrified and thrilled] It’s HAPPENING! I would like it NOTED that I was RIGHT!'],
      ['panic', 'mayor', 'Do not panic! I am panicking on your behalf!', '[pompous, high-pitched] Do NOT panic! I am panicking on your BEHALF!'],
      ['grabThem', 'pip', 'Grab them! You’ve got the arms!', '[child shouting] Grab them! You’ve got the ARMS!'],
      ['upHereNow', 'crowd1', 'I’m fine! I’m just up here now!', '[calling from high up, cheerful] I’m fine! I’m just… up here now!'],
      ['myHouse', 'crowd2', 'Don’t let go! Or do! I can see my house!', '[calling from high up, thrilled] Don’t let go! Or do! I can see my HOUSE!'],
      ['queue', 'crowd3', 'Is this the queue?', '[polite, floating] Is this the queue?'],
      ['foot', 'crowd4', 'I’ve got somebody’s foot. It’s a nice foot.', '[reassuring] I’ve got somebody’s foot. It’s a nice foot.'],
      ['dontLook', 'norm', 'This is not normal! None of this is… don’t look! Don’t look at the coat!', '[clipped, nasal, floating away, panicking] This is not NORMAL! None of this is… don’t look! Don’t look at the COAT!'],
      ['explain', 'norm', 'I can explain. I can’t explain.', '[clipped, nasal, very small voice] I can explain. [pause] I can’t explain.'],
      ['weKnow', 'crowd5', 'We know, Norm. We’ve always known.', '[grumpy older man, kind] We know, Norm. We’ve always known.'],
      ['forty', 'crowd6', 'You go past my window at forty.', '[gently] You go past my window at FORTY.'],
      ['nobodySaid', 'norm', 'And nobody said anything?', '[clipped, nasal, close to tears] And nobody SAID anything?'],
      ['youKnew', 'pip', 'We thought you knew.', '[child, simply] We thought you knew.'],
      ['need', 'norm', 'Right. Yes. What do you need?', '[clipped, nasal, steadying himself, brave] Right. Yes. [pause] What do you need?'],
      ['atYou', 'perigee', 'It isn’t falling. Look at it. It’s looking at you.', '[breathless woman, hushed] It isn’t falling. Look at it. [pause] It’s looking at YOU.'],
      ['askIt', 'perigee', 'Somebody has to go and ask it what it wants.', '[breathless woman, hushed] Somebody has to go and ask it what it wants.'],
      ['onlyLegs', 'legs', 'Don’t look at me. I’ve only got legs.', '[cool, honest] Don’t look at ME. I’ve only got legs.'],
    ],
  },
  friendsCall: {
    channel: 'radio',
    rows: [
      ['doWhat', 'nana', 'You go and do what you have to, dear. I’ll put the kettle on.', '[warm old lady on the phone, steady] You go and do what you have to, dear. I’ll put the kettle on.'],
      ['nearly', 'nana', 'I’ve nearly finished, anyway.', '[warm old lady] I’ve nearly finished, anyway.'],
    ],
  },

  // -------------------------------------------------------------------------------------------
  // 9. CAR WITH MOON?
  climb: {
    channel: 'radio',
    rows: [
      ['goodLuck', 'gary', 'I’ve got a page here that just says “Good luck”. So. Good luck.', '[quiet, sincere, paper] I’ve got a page here that just says “Good luck”. [pause] So. Good luck.'],
      ['jump', 'perigee', 'Gravity’s down to a third! Jump like you mean it!', '[breathless woman over a radio, elated] Gravity’s down to a THIRD! Jump like you MEAN it!'],
      ['theBus', 'legs', 'Up the bus! Up the BUS!', '[cool completely gone, shouting] Up the bus! UP THE BUS!'],
      ['behindYou', 'mayor', 'The city is behind you! Well. Below you.', '[pompous, moved, over a radio] The city is BEHIND you! [pause] Well. Below you.'],
      ['licensed', 'norm', 'You are not licensed for space. I’ve signed it anyway.', '[clipped, nasal, over a radio] You are not licensed for space. [pause] I’ve signed it anyway.'],
      ['longest', 'pip', 'Longest arm in the WORLD!', '[child shouting over a radio] Longest arm in the WOOORLD!'],
    ],
  },
  moon: {
    channel: 'world',
    rows: [
      ['oh', 'moon', 'Oh.', '[a vast, soft, shy, ancient voice, very slow] Oh.'],
      ['itsYou', 'moon', 'It’s you.', '[vast, soft, shy, slow] It’s… you.'],
      ['looking', 'moon', 'I wasn’t falling. I was only looking.', '[vast, soft, shy, slow] I wasn’t falling. I was only… looking.'],
      ['asked', 'moon', 'Somebody asked for a hand. Nobody ever asked me for anything before.', '[vast, soft, slow] Somebody asked for a hand. [pause] Nobody ever asked me for anything… before.'],
      ['gaveMine', 'moon', 'So I gave them mine.', '[vast, soft, slow, simple] So… I gave them mine.'],
      ['lovelyTime', 'moon', 'I wanted to see what they were up to. They’ve been having such a lovely time.', '[vast, soft, slow, smiling] I wanted to see what they were up to. They’ve been having… such a lovely time.'],
      ['tuesday', 'moon', 'Four and a half billion years of nothing. Then one Tuesday: hundreds of high fives.', '[vast, soft, slow, amused] Four and a half billion years… of nothing. Then one Tuesday… hundreds of high fives.'],
      ['cant', 'moon', 'Oh. No. I can’t. I haven’t got any.', '[vast, soft, slow, embarrassed] Oh. No. I can’t. [pause] I haven’t got any.'],
      ['sure', 'moon', 'Are you sure?', '[vast, soft, hardly daring] Are you sure?'],
      ['warm', 'moon', 'Oh. They’re warm.', '[vast, soft, overwhelmed] Oh. [pause] They’re WARM.'],
      ['bumper', 'moon', 'High… bumper.', '[vast, soft, delighted, chuckling] High… bumper.'],
      ['tides', 'moon', 'I should go home. I’m standing on your tides.', '[vast, soft, sheepish] I should go home. I’m standing on your tides.'],
      ['askAgain', 'moon', 'If anybody needs a hand, just ask.', '[vast, soft, warm, slow] If anybody needs a hand… just ask.'],
    ],
  },
  moonRadio: {
    channel: 'announcer',
    rows: [
      ['quiet', 'gary', 'It’s quiet up here.', '[hushed, sincere] It’s quiet up here.'],
      ['already', 'gary', 'How is he already here?', '[baffled] How is he… already HERE?'],
      ['inTheTitle', 'gary', 'No. Wait. They’re yours. They’re in the title.', '[pleading, quiet, no advert voice left] No. Wait. They’re yours. [pause] They’re in the title.'],
    ],
  },

  // -------------------------------------------------------------------------------------------
  // 10. CAR.  →  CAR WITH NANA?  →  CAR WITH ARMS.
  fall: {
    channel: 'announcer',
    rows: [
      ['holdOn', 'gary', 'It can’t hold on to anything. It hasn’t got any…', '[real fear, no advert voice] It can’t hold on to anything. It hasn’t got any…'],
      ['aHand', 'gary', 'CAN SOMEBODY GIVE IT A HAND?', '[shouting with everything he has, desperate] CAN SOMEBODY GIVE IT A HAND?!'],
    ],
  },
  home: {
    channel: 'world',
    rows: [
      ['gotYou', 'crowd1', 'Got you.', '[out of breath, gentle] Got you.'],
      ['gaveAway', 'pip', 'You gave them away.', '[child, very quiet] You gave them away.'],
      ['dentist', 'pip', 'That’s the bravest thing I’ve ever seen. And I’ve been to the dentist.', '[child, serious] That’s the bravest thing I’ve ever seen. [pause] And I’ve been to the dentist.'],
      ['pass', 'norm', 'Four wheels. No arms. You pass.', '[clipped, nasal, reading a form, miserable] Four wheels. No arms. [pause] You pass.'],
      ['dontLike', 'norm', 'I don’t like it.', '[clipped, nasal, quiet] I don’t like it.'],
      ['there', 'nana', 'There you are.', '[warm old lady, at her front door] There you are.'],
      ['notBeige', 'nana', 'You’re not beige.', '[warm old lady, looking the car over] You’re not beige.'],
      ['whereArms', 'nana', 'Oh, love. Where are your arms?', '[warm old lady, tender] Oh, love. Where are your arms?'],
      ['knitting', 'nana', 'Well. It’s a good job I’ve been knitting. I couldn’t think what these were for.', '[warm old lady, brisk to hide it] Well. It’s a good job I’ve been knitting. I couldn’t think WHAT these were for.'],
      ['better', 'nana', 'There. Good as new. Better. Those are wool.', '[warm old lady, satisfied] There. Good as new. [pause] Better. Those are wool.'],
      ['goodOne', 'nana', 'Ooh. That’s a good one.', '[warm old lady, being hugged, muffled] Ooh. That’s a good one.'],
      ['tea', 'nana', 'Now then. Who wants tea?', '[warm old lady, to a crowd] Now then. Who wants tea?'],
    ],
  },
  homeRadio: {
    channel: 'announcer',
    rows: [
      ['fourWheels', 'gary', 'Four wheels. One engine.', '[soft, reading, no velvet] Four wheels. One engine.'],
      ['zero', 'gary', 'Zero…', '[soft] Zero…'],
      ['dontWant', 'gary', 'I don’t want to read this one.', '[soft, putting the paper down] I don’t want to read this one.'],
    ],
  },
  homeCall: {
    channel: 'radio',
    rows: [['kettle', 'nana', 'Kettle’s on, dear. Whenever you’re ready.', '[warm old lady on the phone, gentle] Kettle’s on, dear. Whenever you’re ready.']],
  },
  stinger: {
    channel: 'announcer',
    rows: [
      ['theSun', 'gary', 'Introducing… the Sun.', '[velvety, luxurious, back at work] Introducing… the Sun.'],
      ['comeOn', 'gary', 'Oh, come ON.', '[exasperated, delighted] Oh, come ON!'],
    ],
  },

  // -------------------------------------------------------------------------------------------
  // The Announcer between missions: rare, and never the same one twice in a row.
  free: {
    channel: 'announcer',
    rows: [
      ['idle1', 'gary', 'Available now. Or when it’s finished whatever this is.', '[velvety, waiting] Available now. [pause] Or when it’s finished… whatever this is.'],
      ['idle2', 'gary', 'I’m paid by the minute, so take your time.', '[confiding] I’m paid by the minute, so… take your time.'],
      ['idle3', 'gary', 'And here we see it doing nothing. Which it does very well.', '[velvety, nature documentary] And here we see it… doing nothing. Which it does very well.'],
      ['bus', 'gary', 'It’s on the bus. It is a vehicle, and it’s on the bus.', '[struggling with it] It’s on the bus. It IS a vehicle… and it’s ON the bus.'],
      ['tow', 'gary', 'Fuel economy: excellent.', '[velvety, dry] Fuel economy: excellent.'],
      ['blimp', 'gary', 'That’s the blimp. It’s on the blimp. Of course it is.', '[resigned, fond] That’s the blimp. It’s on the blimp. Of course it is.'],
      ['water', 'gary', 'It is not a boat. We did try to be clear about that.', '[velvety, pained] It is not a boat. We did TRY to be clear about that.'],
      ['hydrant', 'gary', 'Now with free car wash.', '[velvety] Now with free car wash.'],
      ['bail1', 'gary', 'And that’s why we film on a closed road.', '[wincing] Ooh. And THAT’S why we film on a closed road.'],
      ['bail2', 'gary', 'Dents sold separately.', '[velvety, dry] Dents… sold separately.'],
      ['trick1', 'gary', 'Nothing was tested for that.', '[impressed, alarmed] Nothing was tested for that.'],
      ['trick2', 'gary', 'I don’t have a word for that. I have a lot of words.', '[genuinely stuck] I don’t have a word for that. [pause] I have a LOT of words.'],
      ['chain1', 'gary', 'I’m going to need a bigger adjective.', '[thrilled, hiding it] I’m going to need a bigger adjective.'],
      ['chain2', 'gary', 'Would the person writing my script please look out of the window.', '[urgent, delighted] Would the person writing my script please look OUT of the WINDOW.'],
      ['fives', 'gary', 'That’s an entire street. It high-fived an entire street.', '[moved] That’s an entire STREET. It high-fived… an entire street.'],
      ['night', 'gary', 'City driving, after dark. Headlights: eyes. Same thing.', '[velvety, low] City driving… after dark. Headlights. [pause] Eyes. Same thing.'],
      ['rain', 'gary', 'All-weather performance. All-weather… hands.', '[velvety, doubtful] All-weather performance. All-weather… hands.'],
      ['countryside', 'gary', 'Room to breathe. And, apparently, cows.', '[velvety] Room… to breathe. [pause] And, apparently, cows.'],
      ['roofs', 'gary', 'Roads. Who needs them? Legally, it does.', '[velvety] Roads. Who needs them? [pause] Legally, it does.'],
      ['fast', 'gary', 'Nought to… is it still going?', '[velvety, losing the thread] Nought to… is it still GOING?'],
      ['cat', 'gary', 'There’s a cat on it. That isn’t in the brochure.', '[puzzled] There’s a cat on it. That isn’t in the brochure.'],
      ['moonLooks', 'gary', 'Is it me, or is the Moon… no. It’s me.', '[uneasy] Is it me, or is the Moon… [pause] no. It’s me.'],
      ['fame1', 'gary', 'People have started saying “unusual”. As a compliment.', '[pleased, surprised] People have started saying “unusual”. [pause] As a compliment.'],
      ['fame2', 'gary', 'You’re a local oddity. There’s a plaque. It’s a small plaque.', '[proud] You’re a local oddity. There’s a plaque. [pause] It’s a small plaque.'],
      ['fame3', 'gary', 'The whole street’s talking. Mostly to each other, for the first time in years.', '[touched] The whole street’s talking. Mostly to each other… for the first time in years.'],
      ['fame4', 'gary', 'They’re selling mugs. I bought a mug.', '[admitting it] They’re selling mugs. [pause] I bought a mug.'],
      ['fame5', 'gary', 'You are now, officially, famous. I’ve updated the fine print.', '[velvety, proud] You are now, officially… famous. I’ve updated the fine print.'],
      ['fame6', 'gary', 'My mother rang. She’s never rung about an advert before.', '[quietly happy] My mother rang. She’s never rung about an advert before.'],
      ['fame7', 'gary', 'There’s a statue. It’s got more arms than you. They got carried away.', '[amused] There’s a statue. It’s got more arms than YOU. They got carried away.'],
      ['fame8', 'gary', 'I’ve run out of small print. It’s all large now.', '[full of joy] I’ve run out of small print. [pause] It’s ALL large now.'],
    ],
  },

  // -------------------------------------------------------------------------------------------
  // What goes on in the streets when nothing is going on (`moments.ts`). Whoever has had a mission
  // turns up again, getting on with things.
  moment: {
    channel: 'world',
    rows: [
      ['balloon1', 'pip', 'My balloon! It’s gone to see the Moon!', '[a bright, fearless child, calling] My balloon! It’s gone to see the MOON!'],
      ['balloon2', 'pip', 'You got it! Its name is Kevin.', '[delighted child] You GOT it! [pause] Its name is Kevin.'],
      ['queue1', 'crowd3', 'The bus is late. Do us instead.', '[dry, calling across the road] The bus is late. Do US instead.'],
      ['queue2', 'crowd3', 'Best bus I’ve ever missed.', '[quietly pleased] Best bus I’ve ever missed.'],
      ['learner1', 'crowd2', 'I’ve been at this junction since Thursday!', '[calling out of a car window, desperate, cheerful] I’ve been at this junction since THURSDAY!'],
      ['learner2', 'crowd2', 'I’m driving! I’m driving! How do I stop?', '[thrilled, then worried, getting further away] I’m driving! I’m DRIVING! [pause] How do I stop?'],
      ['photo1', 'crowd1', 'Excuse me! You’ve got hands. Would you take our picture?', '[friendly tourist] Excuse me! You’ve got hands. Would you take our picture?'],
      ['photo2', 'crowd1', 'That’s your thumb.', '[looking at a photograph, kind] That’s… your thumb.'],
      ['photo3', 'crowd5', 'It’s a very good thumb.', '[grumpy older man, sincere] It’s a VERY good thumb.'],
      ['dance1', 'crowd4', 'Dance-off! You and us! Go on!', '[screaming fan, over music] DANCE-off! You and us! Go ON!'],
      ['dance2', 'crowd6', 'I felt that in my knees.', '[booming, out of breath, happy] I felt that in my KNEES.'],
      ['cleaner1', 'crowd6', 'Don’t mind me! I missed a bit!', '[calling from high up, straining, polite] Don’t mind me! I missed a bit!'],
      ['cleaner2', 'crowd6', 'Ooh. Ground. I’d forgotten about ground.', '[booming, relieved, tender] Ooh. Ground. [pause] I’d forgotten about ground.'],
      ['mayor1', 'mayor', 'My fellow… pigeons.', '[grand politician, rehearsing, losing heart] My fellow… [pause] pigeons.'],
      ['mayor2', 'mayor', 'Applause! Did everybody see that? Write that down, pigeons!', '[grand politician, overjoyed] Applause! Did everybody SEE that? Write that DOWN, pigeons!'],
      ['olive1', 'olive', 'You! Catch!', '[fierce chef, calling] You! CATCH!'],
      ['olive2', 'olive', 'On the house! You are too thin. Look at your arms.', '[fierce chef, affectionate] On the HOUSE! You are too thin. LOOK at your arms.'],
      ['olive3', 'olive', 'On the house, I said. Not on the roof.', '[fierce chef, sighing] On the HOUSE, I said. Not on the ROOF.'],
      ['norm1', 'norm', 'Quickly. Nobody’s looking.', '[nervous official, whispering] Quickly. Nobody’s looking.'],
      ['norm2', 'norm', 'That did not happen. Same time tomorrow?', '[nervous official, clearing his throat, then hopeful] That did not happen. [pause] Same time tomorrow?'],
      ['perigee1', 'perigee', 'Yesterday it was one thumb wide. Today it’s two!', '[breathless scientist] Yesterday it was ONE thumb wide. Today it’s TWO!'],
      ['perigee2', 'perigee', 'Don’t wave at it! Well. A small one.', '[breathless scientist, hissing, then giving in] Don’t WAVE at it! [pause] Well. A small one.'],
      ['bo1', 'bo', 'She won’t cross. She’s waiting for the green man.', '[slow, calm farmer] She won’t cross. She’s waiting for the green man.'],
      ['bo2', 'bo', 'Well, look at that. She hates everybody.', '[slow, calm farmer, impressed] Well, look at that. She hates EVERYBODY.'],
      ['legs1', 'legs', 'Race you to the corner. I’ve already started.', '[cool, honest, jogging] Race you to the corner. I’ve already started.'],
      ['legs2', 'legs', 'Good race. I’m mostly knees.', '[cool, honest, out of breath] Good race. I’m mostly knees.'],
    ],
  },

  // -------------------------------------------------------------------------------------------
  // What people shout from the pavement. Six voices; short enough to hear at speed.
  bark: {
    channel: 'world',
    rows: [
      ['a1', 'crowd1', 'High five!', '[calling out, cheerful] High five!'],
      ['a2', 'crowd1', 'Over here!', '[calling out] Over here!'],
      ['a3', 'crowd1', 'It touched me!', '[breathless] It TOUCHED me!'],
      ['a4', 'crowd1', 'Is it insured?', '[concerned] Is it insured?'],
      ['a5', 'crowd1', 'Up there! Look! Car!', '[pointing up] Up there! Look! CAR!'],
      ['a6', 'crowd1', 'I dropped my bagel.', '[stunned] I dropped my bagel.'],
      ['b1', 'crowd2', 'Nice arms!', '[calling out, flirty] NICE arms!'],
      ['b2', 'crowd2', 'Do you do shoulders?', '[calling out] Do you do shoulders?'],
      ['b3', 'crowd2', 'I’m never washing this hand.', '[awed] I’m NEVER washing this hand.'],
      ['b4', 'crowd2', 'Was that a car?', '[confused] Was that a CAR?'],
      ['b5', 'crowd2', 'Again! Again!', '[thrilled] Again! AGAIN!'],
      ['b6', 'crowd2', 'My hair!', '[gust of wind] My HAIR!'],
      ['c1', 'crowd3', 'Good grip!', '[impressed, professional] Good grip!'],
      ['c2', 'crowd3', 'Mind the hat!', '[ducking] Mind the hat!'],
      ['c3', 'crowd3', 'That’s going in the newsletter.', '[dry] That’s going in the newsletter.'],
      ['c4', 'crowd3', 'Morning, car.', '[polite] Morning, car.'],
      ['c5', 'crowd3', 'I saw nothing. I saw everything.', '[deadpan] I saw nothing. [pause] I saw everything.'],
      ['c6', 'crowd3', 'That was my bin.', '[flat] That was my bin.'],
      ['d1', 'crowd4', 'It’s HIM!', '[screaming fan] It’s HIM!'],
      ['d2', 'crowd4', 'I love you, car!', '[shouting] I LOVE you, car!'],
      ['d3', 'crowd4', 'Do a flip!', '[shouting] Do a FLIP!'],
      ['d4', 'crowd4', 'He did a flip!', '[shrieking] He did a FLIP!'],
      ['d5', 'crowd4', 'Sign my trousers!', '[shouting] Sign my TROUSERS!'],
      ['d6', 'crowd4', 'Best Tuesday ever!', '[shouting, laughing] Best TUESDAY EVER!'],
      ['e1', 'crowd5', 'In my day cars had doors.', '[grumpy older man] In my day cars had DOORS.'],
      ['e2', 'crowd5', 'Hmph. Lovely.', '[grumpy older man, softening] Hmph. [pause] Lovely.'],
      ['e3', 'crowd5', 'Not on the roof!', '[grumpy older man, shouting up] Not on the ROOF!'],
      ['e4', 'crowd5', 'I’ve got a bad back. Do me gently.', '[grumpy older man, holding up a hand] I’ve got a bad back. Do me gently.'],
      ['e5', 'crowd5', 'Whatever next? Trousers?', '[grumpy older man] Whatever next? TROUSERS?'],
      ['e6', 'crowd5', 'That melon was load-bearing.', '[grumpy older man, wounded] That melon was LOAD-bearing.'],
      ['f1', 'crowd6', 'Go on, son!', '[booming, proud] Go ON, son!'],
      ['f2', 'crowd6', 'Get in!', '[booming] Get IN!'],
      ['f3', 'crowd6', 'That’s how you park!', '[booming, laughing] THAT’S how you park!'],
      ['f4', 'crowd6', 'Put it there!', '[booming, hand out] Put it THERE!'],
      ['f5', 'crowd6', 'Whoa, whoa, whoa!', '[jumping aside] Whoa, whoa, WHOA!'],
      ['f6', 'crowd6', 'What a machine.', '[booming, quietly now] What… a machine.'],
    ],
  },
};

/** Every line, in the order of the script. */
export const SCRIPT: readonly VoiceLine[] = Object.freeze(
  Object.entries(SCENES).flatMap(([scene, { channel, rows }]) =>
    rows.map(([name, speaker, text, read]): VoiceLine => ({ id: `${scene}.${name}`, speaker, text, read, channel: speaker === 'director' ? 'off' : channel })),
  ),
);

const BY_ID = new Map(SCRIPT.map((l) => [l.id, l]));

export function findLine(id: string): VoiceLine | null {
  return BY_ID.get(id) ?? null;
}

/** The ids of a scene's lines, in order. */
export function sceneLines(scene: string): string[] {
  return SCRIPT.filter((l) => l.id.startsWith(`${scene}.`)).map((l) => l.id);
}

/** Who is speaking, as the subtitles say it. */
export const SPEAKER_NAMES: Readonly<Record<SpeakerId, string>> = Object.freeze({
  gary: 'The Announcer',
  director: 'The Director',
  nana: 'Nana',
  pip: 'Pip',
  mayor: 'Mayor Biggs',
  norm: 'Inspector Norm',
  perigee: 'Professor Perigee',
  legs: 'Car With Legs',
  olive: 'Chef Olive',
  bo: 'Farmer Bo',
  moon: 'The Moon',
  crowd1: 'Woman with bagel',
  crowd2: 'Woman with hair',
  crowd3: 'Man with hat',
  crowd4: 'Fan with no voice left',
  crowd5: 'Man on principle',
  crowd6: 'Large man',
});
