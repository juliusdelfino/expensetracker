#!/bin/bash
DIR=$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )
cd "${DIR}"

exec java -Xms128m -Xmx128m -Dapp.name="ExpenseTracker" -Dlogging.config=./config/log4j2.yml -jar bin/expensetracker-${project.version}.jar --spring.config.location=./config/ "$@" 2>&1
