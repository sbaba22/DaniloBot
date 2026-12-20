#ifndef DETERMINIZER_HPP
#define DETERMINIZER_HPP

#include <random>

#include "GameState.hpp"
#include "PlayerView.hpp"

class Determinizer
{
public:
    GameState generate(const PlayerView& view, std::mt19937& rng);
};

#endif