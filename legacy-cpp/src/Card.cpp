#include "Card.hpp"

Card::Card(Suit suit, Rank rank)
    : suit_(suit), rank_(rank)
{}

Suit Card::getSuit() const
{
    return suit_;
}

Rank Card::getRank() const
{
    return rank_;
}

bool Card::operator==(const Card& other) const
{
    return suit_ == other.suit_ && rank_ == other.rank_;
}

int Card::rankStrength() const
{
    switch (rank_) {

    case Asso:
        return 1;

    case Due:
        return 2;

    case Tre:
        return 3;

    case Quattro:
        return 4;

    case Cinque:
        return 5;

    case Sei:
        return 6;

    case Sette:
        return 7;

    case Fante:
        return 8;

    case Cavallo:
        return 9;

    case Re:
        return 10;
    }

    return 0;
}

int Card::suitStrength() const
{
    switch (suit_) {

    case Bastoni:
        return 0;

    case Spade:
        return 1;

    case Coppe:
        return 2;

    case Denari:
        return 3;
    }

    return 0;
}
int Card::strength(bool aceHigh) const
{
    if (rank_ == Asso &&
        suit_ == Denari)
    {
        return aceHigh ? 10000 : -1;
    }

    return suitStrength() * 100
         + rankStrength();
}