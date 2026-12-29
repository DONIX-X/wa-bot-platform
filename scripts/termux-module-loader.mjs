import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const dependencyDir = process.env.WA_BOT_DEPENDENCY_DIR
  ? path.resolve(process.env.WA_BOT_DEPENDENCY_DIR)
  : null;

export async function resolve(specifier, context, nextResolve) {
  if (!dependencyDir ||
      specifier.startsWith('.') ||
      specifier.startsWith('/') ||
      specifier.startsWith('node:') ||
      specifier.startsWith('file:')) {
    return nextResolve(specifier, context);
  }

  try {
    const marker = path.join(dependencyDir, 'package.json');
    const requireFromDependencyRoot = createRequire(marker);
    const resolved = requireFromDependencyRoot.resolve(specifier);
    if (path.isAbsolute(resolved)) {
      return {
        url: pathToFileURL(resolved).href,
        shortCircuit: true,
      };
    }
  } catch {
    // Preserve normal resolution for relative and built-in specifiers.
  }
  return nextResolve(specifier, context);
}
