/**
 * Process-wide singleton holding every collision profile (built-in plus user-defined) and custom channel name.
 * Physics bodies look their profile up by name here and turn it into collision group bits.
 *
 * @gotcha Unknown names are dropped silently: a user profile whose object channel name does not resolve becomes
 * WorldStatic, and overrides naming an unknown profile or channel are skipped.
 * @gotcha `profileOverrides` only modify the built-in profiles; user profiles must carry their responses directly.
 * @gotcha Channels map to bits by `CollisionChannel` declaration order in a 16-bit mask, so reordering or adding
 * channels breaks physics filtering.
 * @see CollisionProfile - the profile class this singleton stores.
 *
 * @module
 */

import { logger } from '../../utils/Logger.js';

import {
  CollisionChannel,
  CollisionMode,
  CollisionProfile,
  CollisionResponse,
  CollisionResponseCustomization,
  CustomChannelConfig,
  DefaultCollisionProfile
} from './CollisionTypes.js';

import type {
  ChannelResponse,
  CollisionConfigData,
  CollisionProfileData,
  CollisionResponseCustomizationData
  ,
  CustomChannelConfigData} from './CollisionTypes.js';

/**
 * Process-wide singleton holding every collision profile (built-in plus user-defined) and custom channel name. Physics
 * bodies look their profile up by name here and turn it into collision group bits.
 *
 * @public
 */
export class CollisionConfig {
  private static instance: CollisionConfig | null = null;

  /** Profiles which can be used to configure collision detection for components */
  public readonly profiles: Array<CollisionProfile>;
  public readonly customChannelConfigs: Array<CustomChannelConfig>;
  /** Overrides applied to the built-in profiles' responses, e.g. to set how they treat your custom channels */
  public readonly profileOverrides: Array<CollisionResponseCustomization>;

  private constructor(config?: CollisionConfigData) {
    // Initialize custom channel configs first
    this.customChannelConfigs = this.createCustomChannelConfigs(config?.customChannelConfigs);

    // Create default profiles (they never list custom channels, so each starts at its channel's default response)
    const defaultProfiles = this.createDefaultProfiles();
    defaultProfiles.forEach(profile => this.applyCustomChannelDefaults(profile, []));

    // Process and create user profiles
    const processedUserProfiles = this.processUserProfiles(config?.userProfiles);

    // Process and create profile overrides
    const processedOverrides = this.processProfileOverrides(config?.profileOverrides);

    // Apply overrides to default profiles
    this.applyProfileOverrides(
      defaultProfiles,
      processedOverrides,
      this.customChannelConfigs
    );

    // Combine all profiles
    this.profiles = [
      ...defaultProfiles,
      ...processedUserProfiles
    ];

    // Store overrides
    this.profileOverrides = processedOverrides;
  }

  private createCustomChannelConfigs(configs?: Array<CustomChannelConfigData>): Array<CustomChannelConfig> {
    return (configs ?? []).map(c =>
      new CustomChannelConfig(c.channel, c.defaultResponse, c.name)
    );
  }

  private processUserProfiles(profiles?: Array<CollisionProfileData>): Array<CollisionProfile> {
    return (profiles ?? []).map(p => {
      const processedResponses = this.processChannelResponses(p.responses ?? []);
      const profile = new CollisionProfile(
        p.name,
        p.mode,
        this.resolveChannelName(p.objectChannelName) ?? CollisionChannel.WorldStatic,
        processedResponses
      );
      this.applyCustomChannelDefaults(profile, processedResponses);
      return profile;
    });
  }

  /** Sets each custom channel's `defaultResponse` on `profile`, except for channels listed in `explicit`. */
  private applyCustomChannelDefaults(profile: CollisionProfile, explicit: Array<ChannelResponse>): void {
    for (const custom of this.customChannelConfigs) {
      if (explicit.some(r => r.channel === custom.channel)) continue;
      const index = profile.responses.findIndex(r => r.channel === custom.channel);
      if (index !== -1) {
        profile.responses[index] = { channel: custom.channel, response: custom.defaultResponse };
      }
    }
  }

  private processProfileOverrides(overrides?: Array<CollisionResponseCustomizationData>): Array<CollisionResponseCustomization> {
    return (overrides ?? []).map(o => {
      const processedCustomizations = this.processChannelResponses(o.responseCustomizations);
      return new CollisionResponseCustomization(o.profileName, processedCustomizations);
    });
  }

  private processChannelResponses(responses: Array<ChannelResponse>): Array<ChannelResponse> {
    return responses.map(r => {
      const resolvedChannel = this.resolveChannelName(r.channel);
      return {
        ...r,
        channel: resolvedChannel ?? r.channel
      };
    });
  }

  private resolveChannelName(channelName: string): CollisionChannel | undefined {
    // Try to match by enum key
    const key = channelName as keyof typeof CollisionChannel;
    if (key in CollisionChannel) {
      return CollisionChannel[key];
    }
    // Try to match by value (stringified number)
    for (const key in CollisionChannel) {
      if (CollisionChannel[key as keyof typeof CollisionChannel].toString() === channelName) {
        return CollisionChannel[key as keyof typeof CollisionChannel];
      }
    }
    // Try to match by custom channel config name
    const customChannelConfig = this.customChannelConfigs.find(c => c.name === channelName);
    if (customChannelConfig) {
      return customChannelConfig.channel;
    }
    return undefined;
  }

  private createDefaultProfiles(): Array<CollisionProfile> {
    return [
      new CollisionProfile(DefaultCollisionProfile.NoCollision, CollisionMode.NoCollision, CollisionChannel.WorldStatic, []),
      new CollisionProfile(DefaultCollisionProfile.BlockAll, CollisionMode.QueryAndPhysics, CollisionChannel.WorldStatic, []),
      new CollisionProfile(DefaultCollisionProfile.OverlapAll, CollisionMode.QueryOnly, CollisionChannel.WorldStatic, [
        { channel: CollisionChannel.WorldStatic, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.WorldDynamic, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.Pawn, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.Visibility, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.Camera, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.PhysicsBody, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.Vehicle, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.Destructible, response: CollisionResponse.Overlap },
      ]),
      new CollisionProfile(DefaultCollisionProfile.BlockAllDynamic, CollisionMode.QueryAndPhysics, CollisionChannel.WorldDynamic, []),
      new CollisionProfile(DefaultCollisionProfile.OverlapAllDynamic, CollisionMode.QueryOnly, CollisionChannel.WorldDynamic, [
        { channel: CollisionChannel.WorldStatic, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.WorldDynamic, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.Pawn, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.Camera, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.PhysicsBody, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.Vehicle, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.Destructible, response: CollisionResponse.Overlap },
      ]),
      new CollisionProfile(DefaultCollisionProfile.IgnoreOnlyPawns, CollisionMode.QueryOnly, CollisionChannel.WorldDynamic, [
        { channel: CollisionChannel.Pawn, response: CollisionResponse.Ignore },
        { channel: CollisionChannel.Vehicle, response: CollisionResponse.Ignore },
      ]),
      new CollisionProfile(DefaultCollisionProfile.Pawn, CollisionMode.QueryAndPhysics, CollisionChannel.Pawn, [
        { channel: CollisionChannel.Visibility, response: CollisionResponse.Ignore },
        { channel: CollisionChannel.Vehicle, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.Camera, response: CollisionResponse.Ignore },
      ]),
      new CollisionProfile(DefaultCollisionProfile.Character, CollisionMode.QueryAndPhysics, CollisionChannel.Pawn, [
        { channel: CollisionChannel.Visibility, response: CollisionResponse.Ignore },
        { channel: CollisionChannel.Vehicle, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.Camera, response: CollisionResponse.Ignore },
        { channel: CollisionChannel.Pawn, response: CollisionResponse.Ignore },
      ]),
      new CollisionProfile(DefaultCollisionProfile.Destructible, CollisionMode.QueryAndPhysics, CollisionChannel.Destructible, []),
      new CollisionProfile(DefaultCollisionProfile.InvisibleWall, CollisionMode.QueryAndPhysics, CollisionChannel.WorldStatic, []),
      new CollisionProfile(DefaultCollisionProfile.InvisibleWallDynamic, CollisionMode.QueryAndPhysics, CollisionChannel.WorldDynamic, []),
      new CollisionProfile(DefaultCollisionProfile.Trigger, CollisionMode.QueryOnly, CollisionChannel.WorldDynamic, [
        { channel: CollisionChannel.WorldStatic, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.WorldDynamic, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.Pawn, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.PhysicsBody, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.Destructible, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.Vehicle, response: CollisionResponse.Overlap },
      ]),
      new CollisionProfile(DefaultCollisionProfile.Ragdoll, CollisionMode.QueryAndPhysics, CollisionChannel.PhysicsBody, [
        { channel: CollisionChannel.Pawn, response: CollisionResponse.Ignore },
      ]),
      new CollisionProfile(DefaultCollisionProfile.Vehicle, CollisionMode.QueryAndPhysics, CollisionChannel.Vehicle, []),
      new CollisionProfile(DefaultCollisionProfile.UI, CollisionMode.QueryOnly, CollisionChannel.WorldDynamic, [
        { channel: CollisionChannel.WorldStatic, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.WorldDynamic, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.Pawn, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.Visibility, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.Camera, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.PhysicsBody, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.Vehicle, response: CollisionResponse.Overlap },
        { channel: CollisionChannel.Destructible, response: CollisionResponse.Overlap },
      ]),
      new CollisionProfile(DefaultCollisionProfile.SpringArmCamera, CollisionMode.QueryOnly, CollisionChannel.Camera, [
        // Ignore Pawn channel so both Pawn and Character profiles are ignored by default.
        { channel: CollisionChannel.Pawn, response: CollisionResponse.Ignore },
      ]),
      new CollisionProfile(DefaultCollisionProfile.WorldOnlyTrace, CollisionMode.QueryOnly, CollisionChannel.WorldStatic, [
        { channel: CollisionChannel.Pawn, response: CollisionResponse.Ignore },
        { channel: CollisionChannel.Vehicle, response: CollisionResponse.Ignore },
        { channel: CollisionChannel.PhysicsBody, response: CollisionResponse.Ignore },
        { channel: CollisionChannel.Visibility, response: CollisionResponse.Ignore },
        { channel: CollisionChannel.Camera, response: CollisionResponse.Ignore },
      ]),
      new CollisionProfile(DefaultCollisionProfile.VisibilityTrace, CollisionMode.QueryOnly, CollisionChannel.Visibility, []),
    ];
  }

  private applyProfileOverrides(
    profiles: Array<CollisionProfile>,
    overrides: Array<CollisionResponseCustomization>,
    customChannelConfigs: Array<CustomChannelConfig>
  ): void {
    overrides.forEach(override => {
      const profile = profiles.find(p => p.name === override.profileName);
      if (profile) {
        override.responseCustomizations.forEach(customization => {
          const resolvedChannel = this.resolveChannelName(customization.channel);
          if (resolvedChannel) {
            const index = profile.responses.findIndex(r => r.channel === resolvedChannel);
            if (index === -1) {
              profile.responses.push({ channel: resolvedChannel, response: customization.response });
            } else {
              profile.responses[index] = { channel: resolvedChannel, response: customization.response };
            }
          }
        });
      }
    });
  }

  /**
   * Gets the singleton instance of CollisionConfig
   * @returns The CollisionConfig instance
   */
  public static getInstance(): CollisionConfig {
    if (!CollisionConfig.instance) {
      CollisionConfig.setup();
    }
    return CollisionConfig.instance!;
  }

  /**
   * Initializes the CollisionConfig singleton with optional custom configuration.
   * Calling it again logs a message and replaces the existing instance.
   *
   * @gotcha Call before bodies are registered: collision groups are computed when a body is created, so
   * existing bodies keep the old profile.
   * @param config Optional configuration to override defaults
   */
  public static setup(config?: CollisionConfigData): void {
    if (CollisionConfig.instance) {
      logger.log('Replacing existing CollisionConfig');
    }

    CollisionConfig.instance = new CollisionConfig(config);
  }

  /**
   * Gets a collision profile by name
   * @param name The name of the profile to find
   * @returns The collision profile or undefined if not found
   */
  public getProfile(name: string): CollisionProfile | undefined {
    return this.profiles.find(profile => profile.name === name);
  }
}

/**
 * Resolves a channel name to a CollisionChannel enum value
 * @param channel The channel name to resolve
 * @returns The resolved CollisionChannel or undefined if not found
 * @internal @derived
 */
export function resolveChannelName(channel: string): CollisionChannel | undefined {
  // Try to match by enum key
  const key = channel as keyof typeof CollisionChannel;
  if (key in CollisionChannel) {
    return CollisionChannel[key];
  }
  // Try to match by value (stringified number)
  for (const key in CollisionChannel) {
    if (CollisionChannel[key as keyof typeof CollisionChannel].toString() === channel) {
      return CollisionChannel[key as keyof typeof CollisionChannel];
    }
  }
  // Try to match by custom channel config name
  const customChannelConfig = CollisionConfig.getInstance().customChannelConfigs.find(config => config.name === channel);
  if (customChannelConfig) {
    return customChannelConfig.channel;
  }
  return undefined;
}

/** @internal @derived */
export function getCollisionChannelIndex(channel: CollisionChannel): number {
  return Object.values(CollisionChannel).indexOf(channel);
}

/** @public */
export function getCollisionChannelBit(channel: CollisionChannel): number {
  return 1 << getCollisionChannelIndex(channel);
}
