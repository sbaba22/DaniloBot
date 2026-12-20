#ifndef MONTECARLOAGENT_HPP
#define MONTECARLOAGENT_HPP

#include <random>
#include <vector>

#include "Determinizer.hpp"
#include "PlayerView.hpp"
#include "GameState.hpp"
#include "Move.hpp"
#include "RolloutPolicy.hpp"

struct MoveStatistics
{
    Move move;
    int visits;
    double winRate;
};

struct SearchResult
{
    std::vector<MoveStatistics> moves;
};

class MonteCarloAgent
{
private:
    
    int simulations_;
    int determinizations_ = 10;
    std::mt19937 rng_;

public:
    MonteCarloAgent(int simulations = 1000);

    SearchResult analyzePosition(const PlayerView& view);

    Move chooseMove(const PlayerView& view);

    SearchResult analyze(const PlayerView& view);

    Move bestMove(const SearchResult& result);

};

#endif