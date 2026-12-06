export { readProjectArgs } from '../../bin/project-args.cjs'

// Recorta o argv conforme empacotado (argv[0]=exe) ou dev (argv[0]=electron, argv[1]=appDir).
export function userArgs(argv: string[], isPackaged: boolean): string[] {
  return argv.slice(isPackaged ? 1 : 2)
}
