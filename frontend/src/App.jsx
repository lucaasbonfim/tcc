import {createBrowserRouter,createRoutesFromElements,RouterProvider,Navigate,Route} from 'react-router-dom';
import ResearchLayout from './components/ResearchLayout';
import AdminProtectedRoute from './components/AdminProtectedRoute';
import AdminLoginPage from './pages/AdminLoginPage';
import ResearchDashboardPage from './pages/ResearchDashboardPage';
import ResearchProjectsPage from './pages/ResearchProjectsPage';
import ResearchProjectFormPage from './pages/ResearchProjectFormPage';
import ResearchProjectPage from './pages/ResearchProjectPage';
import ExperimentInputsPage from './pages/ExperimentInputsPage';
import ExperimentExecutionsPage from './pages/ExperimentExecutionsPage';
import ExperimentExecutionPage from './pages/ExperimentExecutionPage';
import ExperimentJudgementPage from './pages/ExperimentJudgementPage';

const router=createBrowserRouter(createRoutesFromElements(<>
  <Route path="/" element={<Navigate to="/admin" replace/>}/>
  <Route path="/admin/login" element={<AdminLoginPage/>}/>
  <Route path="/admin" element={<AdminProtectedRoute><ResearchLayout/></AdminProtectedRoute>}>
    <Route index element={<ResearchDashboardPage/>}/>
    <Route path="projects" element={<ResearchProjectsPage/>}/>
    <Route path="projects/new" element={<ResearchProjectFormPage/>}/>
    <Route path="projects/:projectId" element={<ResearchProjectPage/>}/>
    <Route path="projects/:projectId/edit" element={<ResearchProjectFormPage/>}/>
    <Route path="projects/:projectId/inputs" element={<ExperimentInputsPage/>}/>
    <Route path="projects/:projectId/executions" element={<ExperimentExecutionsPage/>}/>
    <Route path="projects/:projectId/executions/:executionId" element={<ExperimentExecutionPage/>}/>
    <Route path="projects/:projectId/judgement" element={<ExperimentJudgementPage/>}/>
  </Route>
  <Route path="*" element={<Navigate to="/admin" replace/>}/>
</>));
function App(){return <RouterProvider router={router}/>;}

export default App;
