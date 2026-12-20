#ifndef HAND_HPP
#define HAND_HPP
#include<vector>
#include"Card.hpp"

class Hand{
    private:
    std::vector<Card> hand_;
    public:
    Card playCard(int index);
    int handSize()const;
    void addCard(const Card&);
    bool empty() const;
    const std::vector<Card>& cards() const;
    

};
#endif
