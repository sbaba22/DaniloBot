# DaniloBot

DaniloBot is a C++ implementation of a Perfect Information Monte Carlo (PIMC) agent for "Denari, coppe, spade, bastoni" (informally "Danilo corre senza braccia").


## How it works

The bot makes decisions by repeatedly simulating possible continuations of the current game.

Since the opponents' cards are unknown, it first generates a plausible complete game state consistent with the information available. It then plays out the remainder of the round from that state, using a combination of heuristics and random chance.

This process is repeated many times for each legal move. The outcome of the simulations is used to estimate the expected value of every available action, and the move with the highest average score is selected.


## Features

- Perfect Information Monte Carlo (PIMC) through the determinization of hidden information
- Heuristic rollout policy
- Epsilon-greedy simulations give chance to explore different paths

## Project Structure

```
DaniloBot/
├── include/    # Header files
├── src/        # Source files
├── build/      # Build directory (generated)
├── CMakeLists.txt
└── README.md
```

## Build

Requirements:

- CMake 3.16+
- C++20 compatible compiler

Compile with:

```bash
cmake -B build
cmake --build build
```

## Future Improvements

- Better rollout heuristics
- Better determinization strategies
- Performance optimizations
- Improvements on user interaction
- GUI

##  This project was made for fun. Making it was considerably less fun.