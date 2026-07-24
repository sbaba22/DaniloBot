#ifndef TRICK_HPP
#define TRICK_HPP
#include<vector>
#include"Card.hpp"
struct PlayedCard{
    int playerId;
    Card playedCard;
    bool highAce = false;   
};

class Trick
{
private:
    std::vector<PlayedCard> playedCards_;


public:
    const std::vector<PlayedCard>& getPlayedCards() const;

    void addCard(int playerId, const Card& card, bool highAce = false);

    void clear();

    bool isComplete(int activePlayers) const;

    
};
#endif
