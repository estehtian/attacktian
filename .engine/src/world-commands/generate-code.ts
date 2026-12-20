/**
 * Utility module of the `WorldCommands` namespace that generates TypeScript source for a new game actor or component
 * class and uploads it through the project's storage provider.
 *
 * @gotcha The `generateActorTemplateFile` and `generateComponentTemplateFile` helpers throw when
 * `projectInfo.storageProvider` is unset; there is no fallback.
 *
 * @remarks
 * The generated file declares an options interface and a `GameClass` decorated class with a `beginPlay` override.
 * Actor templates also set `isRoot = true` in the constructor.
 *
 * @module
 */

import { projectInfo } from '../storage/projectContext.js';
import { AssetPath } from '../storage/storageProvider.js';

/**
 * Returns the source text of a new class extending `baseClassName`.
 *
 * @gotcha A name starting with `ENGINE` is used verbatim (`extends ENGINE.X`); any other name is cut to its last `.`
 * segment and imported from a sibling `./<Name>.js` that must export `<Name>Options`.
 * @public @derived namespace-member
 */
export async function generateClassTemplate(name: string, baseClassName: string, type: string) {
  const baseClassNameParts = baseClassName.split('.');
  const isEngineBaseClass = baseClassNameParts[0].startsWith('ENGINE');
  const baseName = isEngineBaseClass ? baseClassName : baseClassNameParts[baseClassNameParts.length - 1];
  const baseClassImport = isEngineBaseClass ? '' : `import { ${baseName}, ${baseName}Options } from './${baseName}.js';`;

  // Generated root classes must set EntityRoot themselves.
  const actorCtor = type === 'actor'
    ? `
  constructor() {
    super();
    this.isRoot = true;
  }
`
    : '\n';

  const classTemplate = `
import * as ENGINE from '@gnsx/genesys.js';
${baseClassImport}

export interface ${name}Options extends ${baseName}Options {
  // Define any specific options here
}

@ENGINE.GameClass()
export class ${name} extends ${baseName} {
${actorCtor}
  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    return true;
  }
}
`;
  return classTemplate;
}

async function generateTemplateFile(
  actorName: string,
  path: string,
  baseClassName: string,
  type: string,
  templateGenerator: (name: string, baseClassName: string, type: string) => Promise<string>
) {
  const templateContent = await templateGenerator(actorName, baseClassName, type);
  const storageProvider = projectInfo.storageProvider;
  if (!storageProvider) {
    throw new Error(`No storage provider found in project context: ${projectInfo.project}`);
  }
  await storageProvider.uploadFile(AssetPath.fromString(path), templateContent);
}

/** @public @derived namespace-member */
export async function generateActorTemplateFile(actorName: string, path: string, baseClassName: string) {
  await generateTemplateFile(actorName, path, baseClassName, 'actor', generateClassTemplate);
}

/** @public @derived namespace-member */
export async function generateComponentTemplateFile(componentName: string, path: string, baseClassName: string) {
  await generateTemplateFile(componentName, path, baseClassName, 'component', generateClassTemplate);
}
