// F9 — detecção de CLIs no PATH (mesma dependência `which` usada por resolveLauncher.ts;
// aqui só precisamos de presença booleana, não do launcher de spawn). Modelos vêm da lista
// estática documentada em @shared/providers — não consultamos o CLI instalado.

import which from 'which'
import { KNOWN_CLIS, CLI_MODELS, type CliDetection } from '@shared/providers'

export function detectClis(): CliDetection[] {
  return KNOWN_CLIS.map((cli) => {
    const found = (which.sync(cli, { nothrow: true }) as string | null) != null
    return found ? { cli, present: true, models: [...CLI_MODELS[cli]] } : { cli, present: false }
  })
}
