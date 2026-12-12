/* Pruebas de la calculadora (operaciones en el campo de valor).  Uso:  node tests/calc-tests.js */
'use strict';
const F = require('./harness.js');
const U = F.utils;
let passed = 0, failed = 0;
function eq(a, b, name) { if (Object.is(a, b) || a === b) passed++; else { failed++; console.log('✗ ' + name + '  → ' + JSON.stringify({ got: a, expected: b })); } }

eq(U.evalExpression('25.000+12.500'), 37500, 'suma con miles');
eq(U.evalExpression('3x15.000'), 45000, 'multiplicación con x');
eq(U.evalExpression('3×15.000'), 45000, 'multiplicación con ×');
eq(U.evalExpression('100.000/4'), 25000, 'división');
eq(U.evalExpression('100.000÷3'), 33333.33, 'división con redondeo');
eq(U.evalExpression('2+3*4'), 14, 'precedencia');
eq(U.evalExpression('(2+3)*4'), 20, 'paréntesis');
eq(U.evalExpression('100.000-10%'), 90000, 'restar porcentaje');
eq(U.evalExpression('80.000+19%'), 95200, 'sumar IVA');
eq(U.evalExpression('15%*200.000'), 30000, 'porcentaje de un valor');
eq(U.evalExpression('1.250,50+0,50'), 1251, 'decimales con coma');
eq(U.evalExpression('25k+5k'), 30000, 'notación k');
eq(U.evalExpression('$ 10.000 + $ 2.000'), 12000, 'con símbolos y espacios');
eq(U.evalExpression('-5+10'), 5, 'negativo al inicio');
ok(Number.isNaN(U.evalExpression('10/0')), 'división entre cero');
ok(Number.isNaN(U.evalExpression('5++')), 'expresión incompleta');
ok(Number.isNaN(U.evalExpression('(5+3')), 'paréntesis sin cerrar');
ok(Number.isNaN(U.evalExpression('abc')), 'texto');
// Integración con parseAmount (campo de valor)
eq(U.parseAmount('45.000+12.500'), 57500, 'parseAmount evalúa operaciones');
ok(Number.isNaN(U.parseAmount('10.000-20.000')), 'parseAmount rechaza resultado negativo');
eq(U.parseAmount('25.000'), 25000, 'parseAmount sigue igual con números simples');
eq(U.parseAmount('12.5'), 12.5, 'punto decimal simple no es operación');
ok(Number.isNaN(U.parseAmount('-500')), 'negativo sigue rechazado');
function ok(c, n) { eq(!!c, true, n); }
// Decimales según la moneda
eq(U.roundToCurrency(33333.33, 'COP'), 33333, 'COP sin decimales');
eq(U.roundToCurrency(33333.5, 'COP'), 33334, 'COP redondea hacia arriba en ,5');
eq(U.roundToCurrency(12.345, 'USD'), 12.35, 'USD con 2 decimales');
eq(U.roundToCurrency(9.999, 'EUR'), 10, 'EUR redondea a 2 decimales');
eq(U.parseAmount('12,50'), 12.5, 'decimales con coma se leen');
eq(U.money(12.5, { currency: 'USD' }), 'US$12,50', 'USD muestra centavos');
eq(U.money(33333.33), '$33.333', 'COP se muestra sin centavos');

console.log('\n' + passed + ' pruebas correctas, ' + failed + ' fallidas');
process.exit(failed ? 1 : 0);
