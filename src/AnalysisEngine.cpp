#include "AnalysisEngine.hpp"
#include<algorithm>



VisiblePlayer& AnalysisEngine::me()
{
    return view_.players[view_.playerIndex];
}
const VisiblePlayer& AnalysisEngine::me() const
{
    return view_.players[view_.playerIndex];
}

VisiblePlayer& AnalysisEngine::player(int index)
{
    return view_.players[index];
}

void AnalysisEngine::ensurePlayers()
{
    if (!view_.players.empty())
        return;

    view_.players.resize(numberOfPlayers_);

    for (VisiblePlayer& p : view_.players) {

        p.lives = 3;
        p.tricksWon = 0;
        p.declaredTricks = -1;
        p.handSize = 0;
    }
}
void AnalysisEngine::setHand(const std::vector<Card>& hand)
{
    ensurePlayers();

    const int handSize = static_cast<int>(hand.size());

    view_.cardsPerPlayer = handSize;

    for (VisiblePlayer& player : view_.players)
    {
        player.handSize = handSize;
    }

    me().visibleCards = hand;
}
void AnalysisEngine::setLives(int playerIndex, int lives)
{
    ensurePlayers();

    player(playerIndex).lives = lives;
}
AnalysisEngine::AnalysisEngine(int numberOfPlayers)
    : agent_( 1000), numberOfPlayers_(numberOfPlayers)
{
    ensurePlayers();

    view_.playerIndex = 0;
    view_.currentPlayer = 0;

    view_.roundNumber = 1;
    view_.cardsPerPlayer = 0;

    view_.phase = GamePhase::Declarations;   

    view_.declarationsMade = 0;
    view_.declaredTricksTotal = 0;
}
void AnalysisEngine::setMyPlayer(int index)
{
    view_.playerIndex = index;
}
void AnalysisEngine::setRound(int round)
{
    view_.roundNumber = round;
}
void AnalysisEngine::setDeclaration(int playerIndex,
                                    int declaration)
{
    ensurePlayers();

    player(playerIndex).declaredTricks = declaration;

    view_.declarationsMade++;

    view_.declaredTricksTotal += declaration;

        view_.currentPlayer = (playerIndex + 1) % view_.players.size();
}
SearchResult AnalysisEngine::analyze()
{
    return agent_.analyze(view_);
}
void AnalysisEngine::setCurrentPlayer(int player)
{
    view_.currentPlayer = player;
}

void AnalysisEngine::setPhase(GamePhase phase)
{
    view_.phase = phase;
}
void AnalysisEngine::playCard(int playerIndex,
                              const Card& card,
                              bool highAce)
{
    ensurePlayers();

    view_.currentTrick.addCard(playerIndex, card, highAce);

    view_.playedCards.push_back(card);

    player(playerIndex).handSize--;

    if (playerIndex == view_.playerIndex)
    {
        auto& hand = me().visibleCards;

        auto it = std::find(hand.begin(), hand.end(), card);

        if (it != hand.end())
            hand.erase(it);
    }
    int activePlayers = 0;

for (const VisiblePlayer& p : view_.players)
{
    if (p.lives > 0)
        ++activePlayers;
}

if (view_.currentTrick.isComplete(activePlayers))
{
    finishTrick();
}
else
{
    do
    {
        view_.currentPlayer =
            (view_.currentPlayer + 1) % numberOfPlayers_;
    }
    while (player(view_.currentPlayer).lives <= 0);
}
}

void AnalysisEngine::newTrick()
{
    view_.currentTrick.clear();
}
int AnalysisEngine::currentPlayer() const
{
    return view_.currentPlayer;
}

bool AnalysisEngine::trickFinished() const
{
    return view_.currentTrick.isComplete(
        static_cast<int>(view_.players.size()));
}

bool AnalysisEngine::roundFinished() const
{
    return me().handSize == 0;
}
void AnalysisEngine::finishTrick()
{
    int winner = GameRules::trickWinner(view_.currentTrick);

    player(winner).tricksWon++;

    view_.currentPlayer = winner;

    view_.currentTrick.clear();
}