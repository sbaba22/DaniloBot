#include"Hand.hpp"
#include<iostream>


int Hand::handSize()const{
    return hand_.size();
}
void Hand::addCard(const Card& card){
    hand_.push_back(card);
}
bool Hand::empty() const {
    return hand_.empty();
}
const std::vector<Card>& Hand::cards() const
{
    return hand_;
}
Card Hand::playCard(int index)
{
    Card card = hand_.at(index);
    hand_.erase(hand_.begin() + index);
    return card;
}
