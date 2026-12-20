genesys.js is a lightweight game engine built on top of [three.js](https://threejs.org/) with an architecture inspired by Unreal Engine. It provides familiar classes like World, SceneNode, PrimitiveNode, Pawn, and PlayerController for easy game development.

# Features
- 🏗️ World–SceneNode tree architecture
- 🎮 Built-in input management
- ⚡ Physics simulation (Havok and Rapier)
- 🕹️ Player controller system
- 🏃 Character movement nodes
- 🧊 Scene graph management
- **Ragdoll Physics**: Realistic physics-based character simulation with seamless transitions between animation and physics control
- **Integration Ready**: Works seamlessly with existing character placeables and animation systems

# Architecture Overview

```mermaid
classDiagram
    World --> InputManager
    World --> SceneNode
    SceneNode --> SceneNode
    PrimitiveNode --|> SceneNode
    SceneNode --|> THREE.Object3D
```

Note that `SceneNode` is also a `THREE.Object3D` so we can reuse their scene graph implementation. Placeables are their own transform roots (`isRoot`); there is no nested Actor/`rootComponent` shell.
# Installation

```bash
pnpm add @gnsx/genesys.js
```
