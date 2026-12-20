#include "MonteCarloAgent.hpp"

#include <cmath>
#include <memory>
#include <stdexcept>
#include <vector>
#include <iostream>
#include <utility>

#include "Deck.hpp"
#include "Game.hpp"
#include "GameRules.hpp"

namespace
{
struct SearchNode;

struct SearchChild
{
    Move move;
    std::unique_ptr<SearchNode> node;
};

struct SearchNode
{
    GameState state;
    std::vector<Move> untriedMoves;
    std::vector<SearchChild> children;
    double totalScore = 0.0;
    int visits = 0;

    SearchNode(const GameState& gameState, int)
    : state(gameState)
{
    if (!GameRules::gameFinished(state)) {
        untriedMoves = GameRules::legalMoves(state);
    }
}
};

void advanceCompletedRounds(GameState& state)
{
    while (GameRules::roundFinished(state) &&
           !GameRules::gameFinished(state)) {
        GameRules::finishRound(state);

        if (GameRules::gameFinished(state)) {
            return;
        }

        GameRules::startRound(state);

        Deck deck;
        deck.shuffle();
        Game::dealCards(state, deck);
    }
}


std::size_t randomIndex(std::mt19937& rng, std::size_t size)
{
    std::uniform_int_distribution<std::size_t> distribution(0, size - 1);
    return distribution(rng);
}

double rollout(GameState state,
               int playerIndex,
               std::mt19937& rng)
{
    advanceCompletedRounds(state);

    RolloutPolicy rolloutPolicy;

    while (!GameRules::roundFinished(state)) {

        const std::vector<Move> moves =
            GameRules::legalMoves(state);

        if (moves.empty()) {

            std::cout << "\n=== ROLLOUT ERROR ===\n";
            std::cout << "Current player: "
                      << state.currentPlayer << '\n';

            std::cout << "Round finished: "
                      << GameRules::roundFinished(state) << '\n';

            std::cout << "Phase: "
                      << static_cast<int>(state.phase) << '\n';

            for (std::size_t i = 0;
                 i < state.players.size();
                 ++i)
            {
                std::cout
                    << "Player " << i
                    << " hand = " << state.players[i].handSize()
                    << " declared = " << state.players[i].getDeclaredTricks()
                    << " won = " << state.players[i].getTricksWon()
                    << '\n';
            }

            throw std::logic_error(
                "No legal move is available during rollout");
        }

        std::uniform_real_distribution<double> prob(0.0, 1.0);



Move move =
    prob(rng) < 0.1
        ? moves[randomIndex(rng, moves.size())]
        : rolloutPolicy.chooseMove(state, rng);
        GameRules::applyMove(
            state,
            move);
    }

    GameRules::finishRound(state);

    const Player& player =
        state.players[playerIndex];

    const int error =
        std::abs(player.getDeclaredTricks()
               - player.getTricksWon());

    return -static_cast<double>(error);
}
SearchChild& selectChild(SearchNode& node)
{
    
    SearchChild* selected = nullptr;
    double bestScore = -1.0;

    for (SearchChild& child : node.children) {
        const double exploitation =
    child.node->totalScore / child.node->visits;
        const double exploration =
            std::sqrt(2.0 * std::log(node.visits) / child.node->visits);
        const double score = exploitation + exploration;

        if (selected == nullptr || score > bestScore) {
            selected = &child;
            bestScore = score;
        }
    }

    return *selected;
}
}

MonteCarloAgent::MonteCarloAgent(int simulations)
    : simulations_(simulations),
      rng_(std::random_device{}())
{
}

SearchResult runSearch(GameState rootState,
                       int simulations,
                       std::mt19937& rng){
                        advanceCompletedRounds(rootState);

    if (GameRules::gameFinished(rootState)) {
        throw std::logic_error("The game is already finished");
    }

    const std::vector<Move> rootMoves = GameRules::legalMoves(rootState);

    if (rootMoves.empty()) {
        throw std::logic_error("No legal move is available");
    }

    const int playerCount = static_cast<int>(rootState.players.size());
    SearchNode root(rootState, playerCount);

    for (int simulation = 0; simulation < simulations; ++simulation) {
        SearchNode* node = &root;
        std::vector<SearchNode*> path = {node};

        while (node->untriedMoves.empty() &&
               !node->children.empty() &&
               !GameRules::gameFinished(node->state)) {
            SearchChild& child = selectChild(*node);
            node = child.node.get();
            path.push_back(node);
        }

        if (!node->untriedMoves.empty() &&
            !GameRules::gameFinished(node->state)) {
            const std::size_t moveIndex =
                randomIndex(rng, node->untriedMoves.size());
            const Move move = node->untriedMoves[moveIndex];
            node->untriedMoves.erase(node->untriedMoves.begin() + moveIndex);

            GameState childState = node->state;
            GameRules::applyMove(childState, move);
            advanceCompletedRounds(childState);

            auto childNode = std::make_unique<SearchNode>(childState, playerCount);
            node->children.push_back({move, std::move(childNode)});
            node = node->children.back().node.get();
            path.push_back(node);
        }

        const double score =
    rollout(node->state,
            rootState.currentPlayer,
            rng);

for (SearchNode* visitedNode : path) {
    ++visitedNode->visits;
    visitedNode->totalScore += score;}
}

    SearchResult result;



for (const SearchChild& child : root.children) {

    const double meanReward =
        child.node->visits == 0
            ? 0.0
            : child.node->totalScore /
              child.node->visits;

    result.moves.emplace_back(
        child.move,
        child.node->visits,
        meanReward);
}

if (result.moves.empty()) {
    throw std::logic_error("No move was explored");
}

return result;
                       }
Move MonteCarloAgent::chooseMove(const PlayerView& view)
{
    SearchResult result = analyze(view);

    if (result.moves.empty()) {
        throw std::logic_error("Search returned no moves");
    }

    std::cout << "\n========== MONTE CARLO ==========\n";

    for (const MoveStatistics& move : result.moves) {

        std::cout
            << "Visits: " << move.visits
            << "   Score: " << move.winRate;

        if (move.move.type == MoveType::Declare) {

            std::cout
                << "   Declare "
                << move.move.declaredTricks;
        }
        else {

            std::cout
                << "   Play "
                << move.move.card;

            if (move.move.aceHigh) {
                std::cout << " (HIGH ACE)";
            }
        }

        std::cout << '\n';
    }

    Move move = bestMove(result);

    std::cout << "\nChosen move -> ";

    if (move.type == MoveType::Declare) {

        std::cout
            << "Declare "
            << move.declaredTricks;
    }
    else {

        std::cout
            << "Play "
            << move.card;

        if (move.aceHigh) {
            std::cout << " (HIGH ACE)";
        }
    }

    std::cout << "\n===============================\n";

    return move;
}
void mergeSearchResults(
    SearchResult& total,
    const SearchResult& partial)
{
    for (const MoveStatistics& partialMove : partial.moves) {

        bool found = false;

        for (MoveStatistics& totalMove : total.moves) {

            if (totalMove.move == partialMove.move) {

                const int totalVisits =
        totalMove.visits + partialMove.visits;

        totalMove.winRate =
        (totalMove.winRate * totalMove.visits +
        partialMove.winRate * partialMove.visits)
        / totalVisits;

totalMove.visits = totalVisits;

                found = true;
                break;
            }
        }

        if (!found) {
            total.moves.push_back(partialMove);
        }
    }
}
SearchResult MonteCarloAgent::analyzePosition(
    const PlayerView& view)
{
    
    
    if (view.playerIndex != view.currentPlayer) {
    std::cerr << "ERROR!\n";
    throw std::invalid_argument(
        "The agent can choose moves only for its player");
    }

    Determinizer determinizer;

    SearchResult totalResult;

    int simulationsPerDet =
        simulations_ / determinizations_;

    for (int i = 0;
         i < determinizations_;
         ++i) {

        GameState rootState =
            determinizer.generate(view, rng_);

        SearchResult partialResult =
            runSearch(rootState,
                      simulationsPerDet,
                      rng_);

        mergeSearchResults(
            totalResult,
            partialResult);
    }

    return totalResult;
}
SearchResult MonteCarloAgent::analyze(const PlayerView& view)
{
    return analyzePosition(view);
}
Move MonteCarloAgent::bestMove(
    const SearchResult& result)
{
    if (result.moves.empty()) {
        throw std::logic_error("No moves available");
    }

    const MoveStatistics* best = &result.moves.front();

    for (const MoveStatistics& move : result.moves) {

        if (move.winRate > best->winRate) {
            best = &move;
        }
    }

    return best->move;
}
