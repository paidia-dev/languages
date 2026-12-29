// What is a hand of poker worth? Each kind of hand is a case of an enum, and
// the match reads like the rules on the box.
enum Worth:
  case StraightFlush, FourOfAKind, FullHouse, Flush, Straight
  case ThreeOfAKind, TwoPairs, OnePair, HighCard

import Worth.*

def worth(hand: String): Worth =
  val cards = hand.split(" ").toList
  val ranks = cards.map(card => "23456789TJQKA".indexOf(card.head)).sorted
  val sameSuit = cards.map(_.last).distinct.size == 1
  val inARow = ranks == (ranks.head to ranks.head + 4)
  // How many cards there are of each rank, the most first
  val sizes = ranks.groupBy(identity).values.map(_.size).toList.sorted.reverse
  sizes match
    case _ if sameSuit && inARow => StraightFlush
    case 4 :: _ => FourOfAKind
    case 3 :: 2 :: _ => FullHouse
    case _ if sameSuit => Flush
    case _ if inARow => Straight
    case 3 :: _ => ThreeOfAKind
    case 2 :: 2 :: _ => TwoPairs
    case 2 :: _ => OnePair
    case _ => HighCard

@main def poker(): Unit =
  val hands = List("8♣ 8♦ Q♥ 3♠ 4♣", "7♥ 7♣ A♦ 7♠ A♥", "2♦ 9♦ 5♦ K♦ J♦", "9♠ T♠ J♠ Q♠ K♠")
  println("The best hand first:")
  for hand <- hands.sortBy(worth(_).ordinal) do println(s"$hand  ${worth(hand)}")
