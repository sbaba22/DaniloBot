#ifndef DECK_HPP
#define DECK_HPP
#include"Card.hpp"
#include<vector>
#include <algorithm>
#include <random>

class Deck{
    std::vector<Card> deck_;
     std::mt19937 rng_;
    public:
    Deck();
    void shuffle();
    Card drawCard();
};
#endif