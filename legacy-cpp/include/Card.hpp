#ifndef CARD_HPP
#define CARD_HPP
#include<ostream>

enum Suit {Denari,Coppe,Spade,Bastoni};
enum Rank{Asso, Due,Tre,Quattro,Cinque,Sei,Sette,Fante,Cavallo,Re};
class Card {
    private:
    Suit suit_;
    Rank rank_;
    int rankStrength() const;
    int suitStrength() const;
    public:
    Card(Suit suit, Rank rank);
    Suit getSuit() const;
    Rank getRank() const;
    bool operator==(const Card& other) const;
    int strength(bool aceHigh = false) const;
    

};
inline std::ostream& operator<<(std::ostream& os,
                                const Card& card)
{
    static const char* suits[] = {
        "Denari",
        "Coppe",
        "Spade",
        "Bastoni"
    };

    static const char* ranks[] = {
        "Asso",
        "Due",
        "Tre",
        "Quattro",
        "Cinque",
        "Sei",
        "Sette",
        "Fante",
        "Cavallo",
        "Re"
    };

    os << ranks[card.getRank()]
       << " di "
       << suits[card.getSuit()];

    return os;
}
#endif
