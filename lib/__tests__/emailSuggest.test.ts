import { describe, it, expect } from 'vitest'
import { suggestEmail } from '../emailSuggest'

describe('suggestEmail — fautes de frappe dans le domaine', () => {
  it.each([
    ['petanque.chassieu4047@gmail.comm', 'petanque.chassieu4047@gmail.com'],
    ['jean@gmial.com', 'jean@gmail.com'],
    ['jean@gmai.com', 'jean@gmail.com'],
    ['jean@gmailcom', 'jean@gmail.com'],
    ['jean@gmail', 'jean@gmail.com'],
    ['jean@gmail.fr', 'jean@gmail.com'],
    ['jean@hotmal.fr', 'jean@hotmail.fr'],
    ['jean@hotmail.frr', 'jean@hotmail.fr'],
    ['jean@yahou.fr', 'jean@yahoo.fr'],
    ['jean@orage.fr', 'jean@orange.fr'],
    ['jean@wanado.fr', 'jean@wanadoo.fr'],
    ['jean@laposte.fr', 'jean@laposte.net'],
    ['jean@skynet.bz', 'jean@skynet.be'],
    ['Jean.Dupont@GMAIL.CON', 'Jean.Dupont@gmail.com'],
    ['contact@club-petanque.frr', 'contact@club-petanque.fr'],
    ['contact@club-petanque.con', 'contact@club-petanque.com'],
  ])('%s → %s', (input, expected) => {
    expect(suggestEmail(input)).toBe(expected)
  })
})

describe('suggestEmail — adresses correctes laissées tranquilles', () => {
  it.each([
    'jean@gmail.com',
    'jean@hotmail.fr',
    'jean@orange.fr',
    'jean@free.fr',
    'jean@skynet.be',
    'contact@club-petanque.fr',
    'alc@cheva.com',
    'jean@gmx.de',
    'jean@yahoo.es',
    'jean@mail.com',
    'president@petanque-chassieu.asso.fr',
  ])('%s → pas de suggestion', (input) => {
    expect(suggestEmail(input)).toBeNull()
  })

  it('ignore les saisies incomplètes', () => {
    expect(suggestEmail('')).toBeNull()
    expect(suggestEmail('jean')).toBeNull()
    expect(suggestEmail('jean@')).toBeNull()
    expect(suggestEmail('@gmail.com')).toBeNull()
  })
})
