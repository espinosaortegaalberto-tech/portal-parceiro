// Lógica pura (sin I/O) sobre ventas manuales.

// CPE y CUI se comparan sin espacios ni diferencias de mayúsculas.
export function normalizarCodigo(codigo) {
  return String(codigo ?? '')
    .replace(/\s+/g, '')
    .toUpperCase()
}

// Quita de las filas del Excel lo que ya se registró a mano en el mismo periodo,
// suministro por suministro: la electricidad se identifica por CPE (id_contrato)
// y el gas por CUI. Una fila dual puede quedarse solo con uno de los dos.
export function descontarVentasManuales(filas, manuales) {
  const cpesLuz = new Set()
  const cuisGas = new Set()
  const cpesGasSinCui = new Set() // ventas de gas registradas antes de pedir el CUI

  for (const v of manuales) {
    if (v.electricidad) cpesLuz.add(normalizarCodigo(v.id_contrato))
    if (v.gas) {
      if (v.cui) cuisGas.add(normalizarCodigo(v.cui))
      else cpesGasSinCui.add(normalizarCodigo(v.id_contrato))
    }
  }

  const restantes = []
  let nOmitidas = 0
  let nParciales = 0

  for (const fila of filas) {
    const cpe = normalizarCodigo(fila.id_contrato)
    const electricidad = fila.electricidad && !cpesLuz.has(cpe)
    const gas =
      fila.gas &&
      !(fila.cui && cuisGas.has(normalizarCodigo(fila.cui))) &&
      !cpesGasSinCui.has(cpe)

    if (!electricidad && !gas) {
      nOmitidas += 1
      continue
    }
    if (electricidad !== fila.electricidad || gas !== fila.gas) nParciales += 1
    restantes.push({ ...fila, electricidad, gas, cui: gas ? fila.cui : null })
  }

  return { filas: restantes, nOmitidas, nParciales }
}
