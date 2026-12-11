// Compact ELN status for the calendar's ID cell (upper-right corner).
// Presentation only; the saved patient value remains "Да", "Нет" or empty.
export function calendarElnIndicator(value){
 const status=String(value??'').trim();
 if(status==='Нет')return '';
 const state=status==='Да'?'yes':'unknown';
 const label=state==='yes'?'ЭЛН: есть':'ЭЛН: не указано';
 return '<span class="calendar-eln-indicator calendar-eln-'+state+'" role="img" aria-label="'+label+'">ЭЛН</span>';
}
