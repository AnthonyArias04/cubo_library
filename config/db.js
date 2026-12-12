const path = require('path');
const {Pool} = require('pg');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });



//Conexión a la base de datos de empleados
const poolEmpleados = new Pool({
    connectionString: process.env.DATABASE_URL_EMPLEADOS,
    ssl: { rejectUnauthorized: false }
});

const poolBiblioteca = new Pool({
    connectionString: process.env.DATABASE_URL_BIBLIOTECA,
    ssl: { rejectUnauthorized: false }
});

async function probarConexiones(){
    try {
        const resEmp=await poolEmpleados.query('SELECT current_database() as db');
        const resBib=await poolBiblioteca.query('SELECT current_database() as db');
        console.log(`Conexión exitosa a la base de datos de empleados: ${resEmp.rows[0].db}`);
        console.log(`Conexión exitosa a la base de datos de biblioteca: ${resBib.rows[0].db}`);
    } catch (error) {
        console.error('Error al probar las conexiones:', error);
    }
}

module.exports = { poolEmpleados, poolBiblioteca, probarConexiones };