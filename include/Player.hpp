#ifndef PLAYER_HPP
#define PLAYER_HPP
#include<vector>

#include "Card.hpp"
#include "Hand.hpp"

class Player
{
private:
    int id_;
    Hand hand_;
    int tricksWon_ = 0;
    int tricksDeclared_ = 0;
    int lives_ = 3;

public:
    Player(int id);

    void addCard(const Card& card);
    Card removeCard(const Card& card);
    Card playCard(int index);
    

    int handSize() const;
    const std::vector<Card>& getHand() const;

    void addTrick();
    void resetTricks();

    void setDeclaredTricks(int tricks);
    void setLives(int lives);
    void setTricksWon(int tricks);
    
    int getTricksWon() const;
    int getDeclaredTricks() const;
    int getLives() const;

    void loseLives(int n);

    bool isAlive() const;

};

#endif
