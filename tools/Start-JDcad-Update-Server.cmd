@echo off
rem AlmostCAD update server: hands this folder out to the AlmostCAD copies that check it (see feed_server.py).
rem This PC only: as it is.   Every PC on the network: add  --host 0.0.0.0  (and allow port 8475 for private networks in Windows Firewall).
title AlmostCAD update server
python "%~dp0feed_server.py" --dir "%~dp0." --port 8475 %*
