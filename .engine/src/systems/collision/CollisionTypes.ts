/**
 * Type definitions for physics collision: channels, modes, responses, default profile names and the profile classes
 * that `CollisionConfig` builds from them.
 *
 * @gotcha `CollisionChannel` supports at most 16 entries (the physics group mask is 16 bits wide) and a channel's
 * bit is its declaration order, so never reorder it or add a 17th.
 *
 * @module
 */

/**
 * Collision channels for gameplay and physics filtering. CustomGameChannel1-8 can be named via CustomChannelConfig.
 *
 * @public @derived reachable
 */
export enum CollisionChannel {
  WorldStatic = 'worldStatic',
  WorldDynamic = 'worldDynamic',
  Pawn = 'pawn',
  Visibility = 'visibility',
  Camera = 'camera',
  PhysicsBody = 'physicsBody',
  Vehicle = 'vehicle',
  Destructible = 'destructible',

  CustomGameChannel1 = 'customGameChannel1',
  CustomGameChannel2 = 'customGameChannel2',
  CustomGameChannel3 = 'customGameChannel3',
  CustomGameChannel4 = 'customGameChannel4',
  CustomGameChannel5 = 'customGameChannel5',
  CustomGameChannel6 = 'customGameChannel6',
  CustomGameChannel7 = 'customGameChannel7',
  CustomGameChannel8 = 'customGameChannel8',

  // for now we can only suport a maximum of 16 channels
}

/**
 * Collision setting for a collision profile
 *
 * @public @derived reachable
 */
export enum CollisionMode {
  NoCollision = 'noCollision',
  QueryOnly = 'queryOnly',
  PhysicsOnly = 'physicsOnly',
  QueryAndPhysics = 'queryAndPhysics',
}

/**
 * Collision response for a collision profile or channel
 *
 * @public @derived reachable
 */
export enum CollisionResponse {
  Ignore = 'ignore',
  Overlap = 'overlap',
  Block = 'block',
}

/**
 * Default collision profiles
 *
 * @public @derived reachable
 */
export enum DefaultCollisionProfile {
  NoCollision = 'NoCollision',
  BlockAll = 'BlockAll',
  OverlapAll = 'OverlapAll',
  BlockAllDynamic = 'BlockAllDynamic',
  OverlapAllDynamic = 'OverlapAllDynamic',
  IgnoreOnlyPawns = 'IgnoreOnlyPawns',
  Pawn = 'Pawn',
  Character = 'Character',
  Destructible = 'Destructible',
  InvisibleWall = 'InvisibleWall',
  InvisibleWallDynamic = 'InvisibleWallDynamic',
  Trigger = 'Trigger',
  Ragdoll = 'Ragdoll',
  Vehicle = 'Vehicle',
  UI = 'UI',
  SpringArmCamera = 'SpringArmCamera',
  /**
   * For queries: only level geometry counts. Bodies on the world static, world dynamic and destructible channels block
   * it; bodies with the `Pawn`, `Character`, `Vehicle` or `Ragdoll` profile do not (a body left on `BlockAll` counts as
   * level geometry). For floor probes, placement, free-space and cover checks.
   */
  WorldOnlyTrace = 'WorldOnlyTrace',
  /**
   * For queries: line of sight on the Visibility channel. Each body decides by its response to Visibility, so
   * `Pawn` and `Character` bodies let it through and a profile override can make glass or foliage see-through.
   */
  VisibilityTrace = 'VisibilityTrace',
  Default = BlockAll,
}

/**
 * Channel response for a collision profile
 *
 * @public @derived reachable
 */
export class ChannelResponse {
  /** The name of the channel. Should match an existing channel in the collision config.
   * It's a string instead of an enum so that users can apply names to the predefined game trace channels.
   * Custom names are configured through CustomChannelConfig.
   */
  channel: string = '';
  /** The collision response */
  response: CollisionResponse = CollisionResponse.Block;
}

/**
 * Names and configures custom game collision channels
 *
 * @public @derived reachable
 */
export class CustomChannelConfig {
  channel: CollisionChannel;
  /** Response every profile starts with for this channel; a profile's own responses and profile overrides win. */
  defaultResponse: CollisionResponse;
  name: string;

  constructor(channel: CollisionChannel, defaultResponse: CollisionResponse, name: string) {
    this.channel = channel;
    this.defaultResponse = defaultResponse;
    this.name = name;
  }
}

/**
 * Defines collision detection mode and channel responses for a component
 *
 * @public @derived reachable
 */
export class CollisionProfile {
  /** The name of the collision response template. Should be unique */
  name: string;
  /** The mode of collision detection to use */
  mode: CollisionMode;
  /** The channel of the object to apply the collision response to */
  objectChannel: CollisionChannel;
  /** The collision responses to apply */
  responses: Array<ChannelResponse>;

  /**
   * @gotcha Responses whose channel is not a `CollisionChannel` value (such as a custom channel's name) are
   * silently dropped.
   */
  constructor(
    name: string,
    mode: CollisionMode,
    objectChannel: CollisionChannel,
    responses: Array<ChannelResponse> = []
  ) {
    // Create default responses for all channels
    this.responses = Object.values(CollisionChannel).map(value => ({
      channel: value,
      response: CollisionResponse.Block
    }));

    // Override with provided responses
    responses.forEach(response => {
      const index = this.responses.findIndex(r => r.channel === response.channel);
      if (index !== -1) {
        this.responses[index] = response;
      }
    });

    this.name = name;
    this.mode = mode;
    this.objectChannel = objectChannel;
  }
}

/**
 * Customization of a collision response profile
 *
 * @public @derived reachable
 */
export class CollisionResponseCustomization {
  /** The name of the collision response profile to customize */
  profileName: string = '';
  /** The channel response customizations to apply */
  responseCustomizations: Array<ChannelResponse> = [];

  constructor(profileName: string, responseCustomizations: Array<ChannelResponse>) {
    this.profileName = profileName;
    this.responseCustomizations = responseCustomizations;
  }
}

/** @public @derived reachable */
export interface CollisionProfileData {
  name: string;
  mode: CollisionMode;
  objectChannelName: string;
  responses?: Array<ChannelResponse>;
}

/** @public @derived reachable */
export interface CustomChannelConfigData {
  channel: CollisionChannel;
  defaultResponse: CollisionResponse;
  name: string;
}

/** @public @derived reachable */
export interface CollisionResponseCustomizationData {
  profileName: string;
  responseCustomizations: Array<ChannelResponse>;
}

/** @public @derived reachable */
export interface CollisionConfigData {
  userProfiles?: Array<CollisionProfileData>;
  customChannelConfigs?: Array<CustomChannelConfigData>;
  profileOverrides?: Array<CollisionResponseCustomizationData>;
}
