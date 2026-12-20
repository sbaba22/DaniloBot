#include <iostream>
#include <vector>

#include "AnalysisEngine.hpp"
#include "Card.hpp"
#include "MonteCarloAgent.hpp"

Card readCard()
{
    int suit;
    int rank;

    std::cout << "\nSeme:\n";
    std::cout << "0 - Denari\n";
    std::cout << "1 - Coppe\n";
    std::cout << "2 - Spade\n";
    std::cout << "3 - Bastoni\n";
    std::cout << "> ";
    std::cin >> suit;

    std::cout << "\nValore:\n";
    std::cout << "0 - Asso\n";
    std::cout << "1 - Due\n";
    std::cout << "2 - Tre\n";
    std::cout << "3 - Quattro\n";
    std::cout << "4 - Cinque\n";
    std::cout << "5 - Sei\n";
    std::cout << "6 - Sette\n";
    std::cout << "7 - Fante\n";
    std::cout << "8 - Cavallo\n";
    std::cout << "9 - Re\n";
    std::cout << "> ";
    std::cin >> rank;

    return Card(static_cast<Suit>(suit),
                static_cast<Rank>(rank));
}
int cardsForRound(int round)
{
    int r = (round - 1) % 7;

    if (r < 6)
        return 6 - r;

    return 0;
}
void printResult(const SearchResult& result)
{
    std::cout << "\n===== ANALISI =====\n";

    for (const MoveStatistics& move : result.moves)
    {
        if (move.move.type == MoveType::Declare)
        {
            std::cout << "Dichiara "
                      << move.move.declaredTricks;
        }
        else
        {
            std::cout << "Gioca "
                      << move.move.card;
        }

        std::cout
            << " | visite: " << move.visits
            << " | score medio: " << move.winRate
            << '\n';
    }
}
int main()
{
int numberOfPlayers;
int myPlayer;
int round;

std::cout << "Numero giocatori: ";
std::cin >> numberOfPlayers;

std::cout << "Il tuo indice(0 = mazziere, senso antiorario): ";
std::cin >> myPlayer;

std::cout << "Round: ";
std::cin >> round;

AnalysisEngine engine(numberOfPlayers);

engine.setMyPlayer(myPlayer);
engine.setRound(round);

std::vector<Card> hand;

int handSize = cardsForRound(round);

for (int i = 0; i < handSize; ++i)
{
    hand.push_back(readCard());
}


engine.setHand(hand);

constexpr int dealer = 0;
int firstPlayer = (dealer + 1) % numberOfPlayers;

std::cout << "\nIl primo a dichiarare e giocare e il giocatore "
          << firstPlayer << ".\n";

engine.setCurrentPlayer(firstPlayer);
engine.setPhase(GamePhase::Declarations);

while (engine.currentPlayer() != myPlayer)
{
    int player = engine.currentPlayer();

    int declaration;

    std::cout << "Dichiarazione del giocatore "
              << player << ": ";

    std::cin >> declaration;

    engine.setDeclaration(player, declaration);
}

SearchResult result = engine.analyze();

MonteCarloAgent agent;

Move best = agent.bestMove(result);

std::cout << "\n===== SUGGERIMENTO =====\n";

if (best.type == MoveType::Declare)
{
    std::cout << "Dichiara "
              << best.declaredTricks
              << " prese.\n";
}
else
{
    std::cout << "Gioca "
              << best.card
              << '\n';
}
printResult(result);

int myDeclaration;

std::cout << "\nLa tua dichiarazione: ";
std::cin >> myDeclaration;

engine.setDeclaration(myPlayer, myDeclaration);
while (engine.currentPlayer() != firstPlayer)
{
    int player = engine.currentPlayer();

    int declaration;

    std::cout << "Dichiarazione del giocatore "
              << player << ": ";

    std::cin >> declaration;

    engine.setDeclaration(player, declaration);
}

engine.setPhase(GamePhase::Playing);
while (!engine.roundFinished())
{
    if (engine.currentPlayer() == myPlayer)
    {
        SearchResult result = engine.analyze();

        Move best = agent.bestMove(result);

        std::cout << "\n===== SUGGERIMENTO =====\n";

        if (best.type == MoveType::PlayCard)
        {
            std::cout << "Gioca "
                      << best.card
                      << '\n';
        }

        Card card = readCard();

        bool highAce = false;

        if (card.getSuit() == Denari &&
            card.getRank() == Asso)
        {
            char risposta;

            std::cout << "Asso alto? (y/n): ";
            std::cin >> risposta;

            highAce = (risposta == 'y' || risposta == 'Y');
        }

        engine.playCard(myPlayer, card, highAce);
    }
    else
    {
        int player = engine.currentPlayer();

        std::cout << "\nCarta giocata dal giocatore "
                  << player
                  << ":\n";

        Card card = readCard();

        bool highAce = false;

        if (card.getSuit() == Denari &&
            card.getRank() == Asso)
        {
            char risposta;

            std::cout << "Asso alto? (y/n): ";
            std::cin >> risposta;

            highAce = (risposta == 'y' || risposta == 'Y');
        }

        engine.playCard(player, card, highAce);
    }
}

    return 0;
}