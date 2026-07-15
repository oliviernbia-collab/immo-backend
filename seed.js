const pool = require('./config/db');

async function seed() {
  const terrains = [
    ['FON001','Parcelle 250m² - FON001',250,4500,900,'N\'Sele','Peniel-Kikimi, N\'Sele, Kinshasa','Parcelle viabilisée bornée, titre foncier inclus',18],
    ['FON002','Parcelle 300m² - FON002',300,3800,760,'Maluku','Maluku I, Route de Maluku, Kinshasa','Terrain plat avec accès route pavée',12],
    ['FON003','Parcelle 500m² - FON003',500,8000,1600,'Mont-Ngafula','Mont-Ngafula, Kimwenza, Kinshasa','Vue panoramique, terrain en légère pente, bornage effectué',24],
    ['FON004','Parcelle 800m² - FON004',800,12000,2400,'Kinkole','Kinkole, Fleuve Congo, Kinshasa','Grand terrain proche fleuve Congo, idéal construction villa',30],
    ['FON005','Parcelle 1000m² - FON005',1000,7500,1500,'Mbankana','Mbankana, RN1, Province de Kinshasa','Terrain agricole et résidentiel, titre foncier cédulé',36],
    ['FON006','Parcelle 200m² - FON006',200,5200,1040,'Kimwenza','Kimwenza, Mont-Ngafula, Kinshasa','Terrain clôturé, viabilisé eau et électricité',12],
    ['FON007','Parcelle 400m² - FON007',400,6000,1200,'N\'Sele','Peniel Phase 2, N\'Sele, Kinshasa','Parcelle dans lotissement sécurisé, accès eau',18],
    ['FON008','Parcelle 600m² - FON008',600,9500,1900,'Maluku','Maluku II, Kinshasa','Terrain plat boisé, idéal villa avec jardin',24],
    ['FON009','Parcelle 1500m² - FON009',1500,18000,3600,'Mont-Ngafula','Lutendele, Mont-Ngafula, Kinshasa','Vaste terrain, possibilité immeuble R+2, titre libre',36],
    ['FON010','Parcelle 2000m² - FON010',2000,22000,4400,'Kinkole','Kinkole Village, Kinshasa','Très grand terrain, idéal complexe résidentiel',48],
    ['FON011','Parcelle 350m² - FON011',350,5800,1160,'N\'Sele','Cité Verte, N\'Sele, Kinshasa','Terrain dans cité planifiée, routes et électricité',18],
    ['FON012','Parcelle 450m² - FON012',450,6200,1240,'Mbankana','Mbankana Zone A, Kinshasa','Parcelle bornée, sol stable, eau potable à 100m',24],
    ['FON013','Parcelle 750m² - FON013',750,11000,2200,'Kimwenza','Kimwenza Résidentiel, Kinshasa','Terrain calme zone résidentielle, bornage officiel',30],
    ['FON014','Parcelle 1200m² - FON014',1200,16500,3300,'N\'Sele','Peniel Phase 3, N\'Sele, Kinshasa','Grand terrain lotissement Péniel, sécurisé 24h/24',36],
    ['FON015','Parcelle 250m² - FON015',250,4200,840,'Maluku','Maluku Centre, Kinshasa','Terrain accessible, proche marché et écoles',12],
    ['FON016','Parcelle 500m² - FON016',500,7800,1560,'Mont-Ngafula','Ngansele, Mont-Ngafula, Kinshasa','Belle vue, terrain en plateau, eau courante',18],
    ['FON017','Parcelle 300m² - FON017',300,4500,900,'Kinkole','Kinkole Est, Kinshasa','Proche berge, terrain sécurisé, titre enregistré',24],
    ['FON018','Parcelle 1000m² - FON018',1000,14000,2800,'N\'Sele','Peniel Kibala, N\'Sele, Kinshasa','Terrain angle de rue, accès deux côtés, viabilisé',30],
    ['FON019','Parcelle 2500m² - FON019',2500,25000,5000,'Mbankana','Mbankana Grandes Parcelles, Kinshasa','Immense terrain, idéal ferme résidentielle ou école',48],
  ];

  const terrainFeatures = JSON.stringify(['Titre foncier inclus','Bornage officiel','Accès route','Zone sécurisée']);
  for (const [code,nom,sup,prix,apport,loc,adr,desc,dispo] of terrains) {
    const mensualite = ((prix - apport) / 240).toFixed(2);
    await pool.query(
      'INSERT IGNORE INTO logements (code_produit,nom,type,superficie,nb_chambres,nb_salles_eau,prix_total,cle_validation,mensualite,duree_paiement,localite,province,adresse,description,disponibilite_mois,statut,features,images) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [code,nom,'foncier',sup,0,0,prix,apport,mensualite,240,loc,'Kinshasa',adr,desc,dispo,'disponible',terrainFeatures,'[]']
    );
  }
  console.log('19 terrains inserted');

  const logements = [
    ['SOA451','F2 Social - SOA451','social',80,2,1,35000,5200,'N\'Sele','Zone A, Peniel-Kikimi, N\'Sele','Appartement F2 social fonctionnel, finitions soignées',18,'["2 Chambres","Salon + Cuisine","1 Salle d\'eau","Eau et électricité"]'],
    ['SOA452','F3 Social - SOA452','social',100,3,2,41100,6100,'Maluku','Lotissement Maluku, Kinshasa','F3 social avec parking, proche commodités',24,'["3 Chambres","Salon + Cuisine","2 Salles d\'eau","Parking"]'],
    ['SOA453','F3 Social - SOA453','social',105,3,2,43500,6500,'Mont-Ngafula','Résidence Verte, Mont-Ngafula','F3 écologique avec jardin partagé',24,'["3 Chambres","Jardin partagé","Cuisine équipée","Sécurité"]'],
    ['SOA454','F2 Social - SOA454','social',75,2,1,32000,4800,'Kinkole','Résidence Fleuve, Kinkole','F2 vue partielle sur fleuve, quartier calme',18,'["2 Chambres","Vue fleuve","Cuisine","Eau et électricité"]'],
    ['SOA455','F3 Social - SOA455','social',110,3,2,45000,6750,'Kimwenza','Cité Soleil, Kimwenza','F3 avec balcon, accès école proche',24,'["3 Chambres","Balcon","Cuisine","Proximité école"]'],
    ['SOA456','F4 Social - SOA456','social',130,4,2,52000,7800,'N\'Sele','Peniel Zone B, N\'Sele','Grand F4 social idéal famille nombreuse',30,'["4 Chambres","Salon + Cuisine","2 Salles d\'eau","Cour"]'],
    ['ECO751','F3 Économique - ECO751','economique',145,3,2,72000,10800,'N\'Sele','Peniel Phase 2, N\'Sele','F3 économique finitions premium, parking deux voitures',24,'["3 Chambres","Parking 2 voitures","Cuisine équipée","Sécurité 24h"]'],
    ['ECO752','F3 Économique - ECO752','economique',155,3,2,78000,11700,'Maluku','Cité Moderne, Maluku','F3 avec terrasse, vue dégagée, quartier résidentiel',24,'["3 Chambres","Terrasse","2 Salles d\'eau","Eau chaude"]'],
    ['ECO753','F4 Économique - ECO753','economique',180,4,2,89000,13350,'Mont-Ngafula','Résidence Horizon, Mont-Ngafula','F4 spacieux, idéal famille, proche centre commercial',30,'["4 Chambres","Salon + Bureau","Cuisine","Parking"]'],
    ['ECO754','F3 Économique - ECO754','economique',160,3,2,80000,12000,'Kinkole','Résidence Soleil, Kinkole','F3 avec jardin privatif, quartier sécurisé 24h',30,'["3 Chambres","Jardin privatif","Cuisine américaine","Sécurité"]'],
    ['ECO755','F4 Économique - ECO755','economique',170,4,3,85000,12750,'Kimwenza','Grand Résidence, Kimwenza','F4 avec 3 salles d\'eau, finitions haut de gamme',30,'["4 Chambres","3 Salles d\'eau","Parking","Climatisation"]'],
    ['PRM001','F4 Premium - PRM001','premium',210,4,3,100000,15000,'N\'Sele','Peniel Premium Zone, N\'Sele','F4 premium avec piscine partagée, sécurité renforcée',24,'["4 Chambres","Piscine","Sécurité 24h","Parking 2 voitures"]'],
    ['PRM002','F5 Premium - PRM002','premium',250,5,3,125000,18750,'Maluku','Villa Park, Maluku','F5 avec terrasse panoramique et dressing',30,'["5 Chambres","Terrasse panoramique","Dressing","Home cinéma"]'],
    ['PRM003','F4 Premium - PRM003','premium',200,4,3,98000,14700,'Mont-Ngafula','Résidence Grand Standing, Mont-Ngafula','F4 vue colline, finitions italiennes, domotique',24,'["4 Chambres","Domotique","Cuisine italienne","Jacuzzi"]'],
    ['PRM004','Villa Premium - PRM004','premium',350,5,4,180000,27000,'Kinkole','Kinkole Village Vert, Kinshasa','Villa indépendante avec jardin tropical, piscine privée',36,'["5 Chambres","Piscine privée","Jardin tropical","Garage 3 voitures"]'],
    ['PRM005','F5 Premium - PRM005','premium',280,5,4,145000,21750,'Kimwenza','Cité des Hauts, Kimwenza','F5 avec ascenseur, salle de sport résidence',36,'["5 Chambres","Ascenseur","Salle de sport","Sécurité biométrique"]'],
    ['PRM006','Villa Premium - PRM006','premium',400,6,4,220000,33000,'N\'Sele','Peniel Elite, N\'Sele','Villa haut standing, 6 chambres, piscine, tennis',48,'["6 Chambres","Piscine","Court de tennis","Personnel de sécurité"]'],
  ];

  for (const [code,nom,type,sup,ch,sdb,prix,apport,loc,adr,desc,dispo,feat] of logements) {
    const mensualite = ((prix - apport) / 240).toFixed(2);
    await pool.query(
      'INSERT IGNORE INTO logements (code_produit,nom,type,superficie,nb_chambres,nb_salles_eau,prix_total,cle_validation,mensualite,duree_paiement,localite,province,adresse,description,disponibilite_mois,statut,features,images) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [code,nom,type,sup,ch,sdb,prix,apport,mensualite,240,loc,'Kinshasa',adr,desc,dispo,'disponible',feat,'[]']
    );
  }
  console.log('17 logements inserted');

  const [[{total}]] = await pool.query('SELECT COUNT(*) as total FROM logements');
  const [[{terrainCount}]] = await pool.query('SELECT COUNT(*) as terrainCount FROM logements WHERE type="foncier"');
  const [[{logCount}]] = await pool.query('SELECT COUNT(*) as logCount FROM logements WHERE type!="foncier"');
  console.log('Total:', total, '| Terrains:', terrainCount, '| Logements:', logCount);
  process.exit(0);
}

seed().catch(e => { console.error(e.message); process.exit(1); });
