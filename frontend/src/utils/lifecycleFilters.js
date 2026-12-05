export const ASSOCIATE_STATUS_TABS = ['Active', 'Quit', 'Failed', 'All'];

export function isAssociateActive(associate) {
  return (associate?.status || 'Active') === 'Active';
}

export function filterAssociatesByStatus(associates = [], statusTab = 'Active') {
  const list = Array.isArray(associates) ? associates : [];
  if (statusTab === 'All') return list;
  return list.filter((associate) => (associate?.status || 'Active') === statusTab);
}

export function filterActiveAssociates(associates = []) {
  return (Array.isArray(associates) ? associates : []).filter(isAssociateActive);
}
