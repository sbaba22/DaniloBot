#include"Card.hpp"
#include"Deck.hpp"

Deck::Deck(){
    for (int s = Denari; s <= Bastoni; ++s)
{
    for (int r = Asso; r <= Re; ++r)
    {
        deck_.emplace_back(static_cast<Suit>(s),
                                static_cast<Rank>(r));
    }
}};
void Deck::shuffle()
{
    static std::random_device rd;
    static std::mt19937 gen(rd());

    std::shuffle(deck_.begin(), deck_.end(), gen);
}
Card Deck::drawCard()
{
    Card card = deck_.back();
    deck_.pop_back();
    return card;
}
