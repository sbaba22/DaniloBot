#include "Trick.hpp"

void Trick::addCard(int playerId, const Card& card, bool highAce)
{
    playedCards_.push_back({playerId, card, highAce});
}

void Trick::clear()
{
    playedCards_.clear();
}

bool Trick::isComplete(int activePlayers) const
{
    return playedCards_.size() == activePlayers;
}
const std::vector<PlayedCard>& Trick::getPlayedCards() const
{
    return playedCards_;
} 
